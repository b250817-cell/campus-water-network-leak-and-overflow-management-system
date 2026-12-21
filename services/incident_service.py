"""Incident logic: create from reports, list, detail, status, crew, history.

Mutating functions are async because they broadcast Live_Events after the
commit: ``incident.created`` / ``incident.updated``, ``crew.updated`` when a
crew is assigned or released, and ``topology.updated`` (only the changed ids)
when the derived node or edge statuses change.

Every write phase runs in one transaction. If anything fails before the
commit, the session is rolled back, nothing is broadcast, and the error is
re-raised (a ``SQLAlchemyError`` becomes HTTP 500 in the global handler).
"""

from __future__ import annotations

import logging
import re
from enum import Enum
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Crew, Incident, IncidentHistory, Report, utcnow
from schemas.common import IncidentStatus, ReportSource, ReportStatus, format_utc
from schemas.history import HistoryEntryRead
from schemas.incident import IncidentDetail, IncidentSummary
from services import crew_service, graph_adapter, history_service
from services.live_manager import live, publish_topology_diff
from services.network_graph import supplied_nodes, supply_path
from services.topology_service import load_graph, snapshot_statuses

logger = logging.getLogger(__name__)

Graph = dict


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def _value(item: Enum | str | None) -> str | None:
    """Plain string for an enum member or string, None stays None."""
    return getattr(item, "value", item)


def _natural_key(identifier: str) -> list[Any]:
    """Sort key so that ``V2`` comes before ``V10``."""
    return [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", identifier)]


def _rollback_on_error(db: Session) -> None:
    try:
        db.rollback()
    except Exception:  # pragma: no cover - the original error matters more
        logger.exception("Rollback failed")


def _get_or_404(db: Session, incident_id: int) -> Incident:
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


def _unknown_reports(missing: list[int]) -> HTTPException:
    ids = ", ".join(str(item) for item in missing)
    return HTTPException(
        status_code=422,
        detail=[
            {
                "loc": ["body", "report_ids"],
                "msg": f"Report(s) not found: {ids}",
                "type": "value_error",
            }
        ],
    )


def _invalid_status(status: Any) -> HTTPException:
    return HTTPException(
        status_code=422,
        detail=[
            {
                "loc": ["body", "status"],
                "msg": f"Invalid incident status: {status!r}",
                "type": "value_error",
            }
        ],
    )


# --------------------------------------------------------------------------
# Serialization
# --------------------------------------------------------------------------
def incident_summary(incident: Incident) -> IncidentSummary:
    """``IncidentSummary`` built from the ORM incident."""
    return IncidentSummary.model_validate(incident)


def incident_payload(incident: Incident) -> dict[str, Any]:
    """JSON-ready summary dictionary, used for ``incident.created``/``updated``."""
    return incident_summary(incident).model_dump(mode="json")


def incident_detail(db: Session, incident: Incident) -> IncidentDetail:
    """``IncidentDetail`` with linked reports, crew, and ordered history."""
    detail = IncidentDetail.model_validate(incident)
    crew = db.get(Crew, incident.crew_id) if incident.crew_id else None
    history = history_service.list_for_incident(db, incident.id)
    return detail.model_copy(
        update={
            "crew": crew_service.crew_to_read(db, crew) if crew is not None else None,
            "history": [HistoryEntryRead.model_validate(entry) for entry in history],
        }
    )


def incident_detail_payload(db: Session, incident: Incident) -> dict[str, Any]:
    """JSON-ready detail dictionary."""
    return incident_detail(db, incident).model_dump(mode="json")


def _report_dict(report: Report) -> dict[str, Any]:
    """Report as passed to the graph adapter."""
    return {
        "id": report.id,
        "building_id": report.building_id,
        "report_type": report.report_type,
        "created_at": format_utc(report.created_at),
    }


# --------------------------------------------------------------------------
# Valve recommendation
# --------------------------------------------------------------------------
def _is_cut_off(
    node_id: str,
    valve_id: str,
    starved: set[str],
    nodes: dict[str, dict],
    supplied_after: set[str],
) -> bool:
    """True when ``node_id`` receives no supply once ``valve_id`` is closed.

    A node counts when the engine lists it as starved, when it is the closed
    valve itself (or another closed valve), or when it is a valve that the
    supply can no longer reach (valves never appear in ``starved_nodes``).
    """
    if node_id == valve_id or node_id in starved:
        return True
    node = nodes.get(node_id)
    if node is not None and node.get("type") == "valve":
        return node.get("state") == "closed" or node_id not in supplied_after
    return False


def recommend_valve(db: Session, incident: Incident) -> dict[str, Any] | None:
    """Choose the minimum-impact valve that isolates the incident's root cause.

    Candidates are the valve nodes on the supply path to the root cause. Each
    candidate is simulated through the graph adapter. A result is kept when it
    isolates the root cause: for a root cause pipe, every endpoint is starved
    or a closed valve; for a root cause node, the node is starved or is the
    valve itself. The lowest ``impact_count`` wins, with the lowest valve id as
    tie-break.

    Sets ``recommended_valve_id`` and ``isolation`` on the incident (both None
    when no valve qualifies) without committing, and returns the chosen
    ``IsolationResult`` dictionary or None.
    """
    chosen: dict[str, Any] | None = None
    root_id = incident.root_cause_id

    if root_id:
        graph = load_graph(db)
        nodes = {node["id"]: node for node in graph["nodes"]}
        endpoints: list[str] | None = None
        if incident.root_cause_type == "pipe":
            for edge in graph["edges"]:
                if edge["id"] == root_id:
                    endpoints = [edge["source"], edge["target"]]
                    break
        elif root_id in nodes:
            endpoints = [root_id]

        if endpoints is not None:
            candidates = [
                node_id
                for node_id in supply_path(graph, root_id)
                if nodes.get(node_id, {}).get("type") == "valve"
            ]
            qualified: list[dict[str, Any]] = []
            for valve_id in candidates:
                result = dict(graph_adapter.simulate_valve(graph, valve_id))
                closed_graph = {
                    "nodes": [
                        dict(node, state="closed") if node["id"] == valve_id else node
                        for node in graph["nodes"]
                    ],
                    "edges": graph["edges"],
                }
                supplied_after = supplied_nodes(closed_graph)
                starved = set(result.get("starved_nodes", []))
                if all(
                    _is_cut_off(end, valve_id, starved, nodes, supplied_after)
                    for end in endpoints
                ):
                    qualified.append(result)
            if qualified:
                chosen = min(
                    qualified,
                    key=lambda r: (r["impact_count"], _natural_key(r["valve_id"])),
                )

    incident.recommended_valve_id = chosen["valve_id"] if chosen else None
    incident.isolation = chosen
    return chosen


# --------------------------------------------------------------------------
# Queries
# --------------------------------------------------------------------------
def list_incidents(db: Session, status: IncidentStatus | str | None = None) -> list[Incident]:
    """All incidents ordered by id, optionally only those with this status."""
    stmt = select(Incident).order_by(Incident.id)
    if status is not None:
        stmt = stmt.where(Incident.status == _value(status))
    return list(db.scalars(stmt))


def get_incident(db: Session, incident_id: int) -> Incident:
    """The incident with this id, or HTTP 404 ``Incident not found``."""
    return _get_or_404(db, incident_id)


def list_history(db: Session, incident_id: int) -> list[IncidentHistory]:
    """History of an incident ordered by timestamp ascending. 404 if unknown."""
    _get_or_404(db, incident_id)
    return history_service.list_for_incident(db, incident_id)


# --------------------------------------------------------------------------
# Mutations
# --------------------------------------------------------------------------
async def create_incident(
    db: Session,
    title: str,
    report_ids: list[int],
    source: ReportSource | str = ReportSource.manual,
) -> Incident:
    """Create an ``open`` incident from existing reports.

    Every report id is validated first: HTTP 422 (naming ``body.report_ids``)
    when any is missing, and nothing is created. The reports are linked and set
    to ``merged``, the root cause and recommended valve are stored, a
    ``created`` history entry is recorded, and the transaction is committed.
    Then ``incident.created`` and the topology diff are broadcast.
    """
    unique_ids = list(dict.fromkeys(report_ids))
    reports = {
        report.id: report
        for report in db.scalars(select(Report).where(Report.id.in_(unique_ids)))
    }
    missing = [report_id for report_id in unique_ids if report_id not in reports]
    if missing or not unique_ids:
        raise _unknown_reports(missing)
    linked = [reports[report_id] for report_id in unique_ids]

    before = snapshot_statuses(db)
    try:
        incident = Incident(
            title=title,
            status=IncidentStatus.open.value,
            source=_value(source),
        )
        db.add(incident)
        db.flush()

        for report in linked:
            report.incident_id = incident.id
            report.status = ReportStatus.merged.value
            report.updated_at = utcnow()

        root = graph_adapter.find_root_cause(load_graph(db), [_report_dict(r) for r in linked])
        incident.root_cause_id = root["root_cause_id"] or None
        incident.root_cause_type = root["root_cause_type"]
        incident.root_cause_label = root["label"]
        incident.root_cause_confidence = root["confidence"]
        db.flush()

        recommend_valve(db, incident)

        history_service.record(
            db,
            incident.id,
            "created",
            {
                "title": title,
                "report_ids": [report.id for report in linked],
                "source": _value(source),
            },
        )
        db.commit()
    except Exception:
        _rollback_on_error(db)
        raise

    db.refresh(incident)
    after = snapshot_statuses(db)
    await live.broadcast("incident.created", incident_payload(incident))
    await publish_topology_diff(before, after)
    return incident


async def update_status(
    db: Session, incident_id: int, status: IncidentStatus | str
) -> Incident:
    """Set the incident status and broadcast ``incident.updated``.

    404 for an unknown incident, 422 for an undefined status. When the status
    does not change, nothing is written or sent. A real change records a
    ``status_changed`` history entry with the previous and new status. Moving to
    ``resolved`` also sets every linked report to ``resolved`` and releases the
    assigned crew (``crew.updated`` is sent after the commit).
    """
    try:
        new_status = IncidentStatus(_value(status)).value
    except ValueError:
        raise _invalid_status(status) from None

    incident = _get_or_404(db, incident_id)
    previous = incident.status
    if previous == new_status:
        return incident

    before = snapshot_statuses(db)
    released: Crew | None = None
    try:
        incident.status = new_status
        incident.updated_at = utcnow()
        history_service.record(
            db,
            incident.id,
            "status_changed",
            {"previous_status": previous, "new_status": new_status},
        )
        if new_status == IncidentStatus.resolved.value:
            for report in incident.reports:
                report.status = ReportStatus.resolved.value
                report.updated_at = utcnow()
            released = crew_service.release_crew_for_incident(db, incident)
        db.commit()
    except Exception:
        _rollback_on_error(db)
        raise

    db.refresh(incident)
    after = snapshot_statuses(db)
    await live.broadcast("incident.updated", incident_payload(incident))
    if released is not None:
        await crew_service.broadcast_crew_updated(db, released)
    await publish_topology_diff(before, after)
    return incident


async def assign_crew(db: Session, incident_id: int, crew_id: str) -> Incident:
    """Assign an available crew to the incident.

    The crew is set to ``assigned`` and the incident to ``crew_assigned`` (see
    ``crew_service.apply_assignment``), a ``crew_assigned`` history entry with
    ``crew_id`` is recorded, and after the commit ``incident.updated`` and
    ``crew.updated`` are broadcast. 404 for an unknown incident or crew, 409
    when the crew is already assigned (nothing changes).
    """
    incident = _get_or_404(db, incident_id)
    crew = db.get(Crew, crew_id)
    if crew is None:
        raise HTTPException(status_code=404, detail="Crew not found")

    before = snapshot_statuses(db)
    try:
        crew_service.apply_assignment(db, incident, crew)  # 409 before any change
        incident.updated_at = utcnow()
        history_service.record(db, incident.id, "crew_assigned", {"crew_id": crew.id})
        db.commit()
    except Exception:
        _rollback_on_error(db)
        raise

    db.refresh(incident)
    db.refresh(crew)
    after = snapshot_statuses(db)
    await live.broadcast("incident.updated", incident_payload(incident))
    await crew_service.broadcast_crew_updated(db, crew)
    await publish_topology_diff(before, after)
    return incident
