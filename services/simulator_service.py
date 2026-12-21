"""Fault simulator: stage and reset the Mainline B Rupture scenario.

``trigger`` creates the 9 scenario reports (broadcasting each one), merges them
into one incident through ``incident_service``, and moves the one-row
``simulation_state`` table from ``idle`` to ``running`` to ``completed``.
``reset`` returns the demo to a clean state so it can run again.

A module-level ``asyncio.Lock`` serializes ``trigger`` and ``reset``, so a
second request never observes a half-finished run.
"""

from __future__ import annotations

import asyncio
import logging

from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from config import get_settings
from data.simulator_scenario import INCIDENT_TITLE, SCENARIO_REPORTS
from models import Crew, Incident, IncidentHistory, Report, Valve
from models import SimulationState as SimulationStateRow
from schemas.common import ReportSource
from schemas.graph import RootCause
from schemas.report import ReportCreate
from schemas.simulator import SimulatorResult, SimulatorStatus
from services import incident_service, report_service
from services.live_manager import live, publish_topology_diff
from services.topology_service import snapshot_statuses

logger = logging.getLogger(__name__)

IDLE = "idle"
RUNNING = "running"
COMPLETED = "completed"
SIMULATOR_SOURCE = ReportSource.simulator.value

_lock = asyncio.Lock()


# --------------------------------------------------------------------------
# State row helpers
# --------------------------------------------------------------------------
def _state_row(db: Session) -> SimulationStateRow:
    """The one-row simulation state, created as ``idle`` when missing."""
    row = db.get(SimulationStateRow, 1)
    if row is None:
        row = SimulationStateRow(id=1, state=IDLE, incident_id=None)
        db.add(row)
        db.flush()
    return row


def _set_state(db: Session, state: str, incident_id: int | None) -> None:
    """Write the state row and commit."""
    row = _state_row(db)
    row.state = state
    row.incident_id = incident_id
    db.commit()


async def _broadcast_state(state: str, incident_id: int | None) -> None:
    await live.broadcast(
        "simulation.state_changed", {"state": state, "incident_id": incident_id}
    )


def _rollback(db: Session) -> None:
    try:
        db.rollback()
    except Exception:  # pragma: no cover - the original error matters more
        logger.exception("Rollback failed")


# --------------------------------------------------------------------------
# Status
# --------------------------------------------------------------------------
def get_status(db: Session) -> SimulatorStatus:
    """Current simulation state and the id of the simulated incident, if any."""
    row = db.get(SimulationStateRow, 1)
    if row is None:
        return SimulatorStatus(state=IDLE, incident_id=None)
    return SimulatorStatus(state=row.state, incident_id=row.incident_id)


# --------------------------------------------------------------------------
# Cleanup shared by the failure path and reset
# --------------------------------------------------------------------------
def _delete_incidents_and_history(db: Session, incident_ids: list[int]) -> None:
    """Delete history, then incidents, for these ids. No commit."""
    if not incident_ids:
        return
    db.execute(
        delete(IncidentHistory)
        .where(IncidentHistory.incident_id.in_(incident_ids))
        .execution_options(synchronize_session=False)
    )
    # Keep reports that are not simulator data, but drop their dangling link.
    db.execute(
        update(Report)
        .where(Report.incident_id.in_(incident_ids), Report.source != SIMULATOR_SOURCE)
        .values(incident_id=None)
        .execution_options(synchronize_session=False)
    )
    db.execute(
        delete(Incident)
        .where(Incident.id.in_(incident_ids))
        .execution_options(synchronize_session=False)
    )


async def _undo_failed_run(db: Session, report_ids: list[int]) -> None:
    """Remove the data created by a failed run and set the state to ``idle``."""
    _rollback(db)
    before = snapshot_statuses(db)

    incident_ids: list[int] = []
    if report_ids:
        incident_ids = [
            value
            for value in db.scalars(
                select(Report.incident_id)
                .where(Report.id.in_(report_ids), Report.incident_id.is_not(None))
                .distinct()
            )
        ]

    # Clear the state row first so the incident FK never points at a deleted row.
    row = _state_row(db)
    row.state = IDLE
    row.incident_id = None
    db.flush()

    _delete_incidents_and_history(db, incident_ids)
    if report_ids:
        db.execute(
            delete(Report)
            .where(Report.id.in_(report_ids))
            .execution_options(synchronize_session=False)
        )
    db.commit()
    db.expire_all()

    await publish_topology_diff(before, snapshot_statuses(db))
    await _broadcast_state(IDLE, None)


# --------------------------------------------------------------------------
# Trigger
# --------------------------------------------------------------------------
async def trigger(db: Session) -> SimulatorResult:
    """Run the Mainline B Rupture scenario.

    HTTP 409 (and nothing created) unless the state is ``idle``. On any other
    failure the data created by this run is deleted, the state returns to
    ``idle``, and the error is re-raised (HTTP 500 through the global handler).
    """
    async with _lock:
        row = _state_row(db)
        if row.state != IDLE:
            db.rollback()  # discard a row created by _state_row, if any
            raise HTTPException(
                status_code=409, detail="Simulation already running or completed"
            )

        _set_state(db, RUNNING, None)
        await _broadcast_state(RUNNING, None)

        report_ids: list[int] = []
        try:
            delay_seconds = get_settings().sim_step_delay_ms / 1000
            for index, item in enumerate(SCENARIO_REPORTS):
                if index > 0 and delay_seconds > 0:
                    await asyncio.sleep(delay_seconds)
                report = await report_service.create_report(
                    db,
                    ReportCreate(
                        building_id=item["building_id"],
                        report_type=item["report_type"],
                        description=item["description"],
                        reporter_name=item.get("reporter_name"),
                    ),
                    source=SIMULATOR_SOURCE,
                )
                report_ids.append(report.id)

            incident = await incident_service.create_incident(
                db, INCIDENT_TITLE, report_ids, source=SIMULATOR_SOURCE
            )
            incident_id = incident.id
            root_cause = RootCause(
                root_cause_id=incident.root_cause_id,
                root_cause_type=incident.root_cause_type,
                label=incident.root_cause_label,
                confidence=incident.root_cause_confidence,
            )
            recommended_valve_id = incident.recommended_valve_id

            _set_state(db, COMPLETED, incident_id)
        except (Exception, asyncio.CancelledError):
            try:
                await _undo_failed_run(db, report_ids)
            except Exception:
                logger.exception("Cleanup after a failed simulator run failed")
                _rollback(db)
            raise

        await _broadcast_state(COMPLETED, incident_id)
        return SimulatorResult(
            incident_id=incident_id,
            report_ids=report_ids,
            root_cause=root_cause,
            recommended_valve_id=recommended_valve_id,
        )


# --------------------------------------------------------------------------
# Reset
# --------------------------------------------------------------------------
async def reset(db: Session) -> SimulatorStatus:
    """Return the demo to a clean ``idle`` state.

    Simulator history, incidents, and reports are deleted only when the state
    is not ``idle``. In every case all valves are opened, all crews become
    available, remaining incidents lose their crew, and the state is ``idle``.
    """
    async with _lock:
        before = snapshot_statuses(db)
        try:
            row = _state_row(db)
            was_idle = row.state == IDLE

            # Clear the FK to the incident before the incident is deleted.
            row.state = IDLE
            row.incident_id = None
            db.flush()

            if not was_idle:
                incident_ids = list(
                    db.scalars(
                        select(Incident.id).where(Incident.source == SIMULATOR_SOURCE)
                    )
                )
                _delete_incidents_and_history(db, incident_ids)
                db.execute(
                    delete(Report)
                    .where(Report.source == SIMULATOR_SOURCE)
                    .execution_options(synchronize_session=False)
                )

            db.execute(
                update(Valve).values(state="open").execution_options(synchronize_session=False)
            )
            db.execute(
                update(Crew)
                .values(availability="available")
                .execution_options(synchronize_session=False)
            )
            db.execute(
                update(Incident)
                .where(Incident.crew_id.is_not(None))
                .values(crew_id=None)
                .execution_options(synchronize_session=False)
            )
            db.commit()
            db.expire_all()
        except Exception:
            _rollback(db)
            raise

        await publish_topology_diff(before, snapshot_statuses(db))
        await _broadcast_state(IDLE, None)
        return SimulatorStatus(state=IDLE, incident_id=None)
