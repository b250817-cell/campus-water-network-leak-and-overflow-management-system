"""Valve logic: list, get, toggle, and simulate closing a valve.

``list_valves`` and ``get_valve`` return ``ValveRead`` objects whose
``controlled_nodes`` are the nodes starved when that valve is closed, taken
from ``graph_adapter.simulate_valve`` on the current graph.

``toggle`` is async because it broadcasts ``valve.updated`` and the
``topology.updated`` diff after the commit. On a database error the session is
rolled back, nothing is broadcast, and the error is re-raised so the global
handler can return HTTP 500. ``simulate_close`` only reads: it never commits,
writes history, or broadcasts.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models import Incident, Valve
from schemas.valve import ValveRead
from services import graph_adapter, history_service, topology_service
from services.live_manager import live, publish_topology_diff

logger = logging.getLogger(__name__)

OPEN = "open"
CLOSED = "closed"


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def _get_or_404(db: Session, valve_id: str) -> Valve:
    valve = db.get(Valve, valve_id)
    if valve is None:
        raise HTTPException(status_code=404, detail="Valve not found")
    return valve


def _to_read(valve: Valve, graph: dict) -> ValveRead:
    """Build a ``ValveRead`` with ``controlled_nodes`` from ``simulate_valve``."""
    result = graph_adapter.simulate_valve(graph, valve.id)
    return ValveRead(
        id=valve.id,
        label=valve.label,
        state=valve.state,
        controlled_nodes=list(result["starved_nodes"]),
    )


def valve_payload(valve: ValveRead) -> dict[str, Any]:
    """JSON-ready valve dictionary, used for ``valve.updated``."""
    return valve.model_dump(mode="json")


# --------------------------------------------------------------------------
# Queries
# --------------------------------------------------------------------------
def list_valves(db: Session) -> list[ValveRead]:
    """Every valve ordered by id, with the nodes each one controls."""
    graph = topology_service.load_graph(db)
    return [_to_read(valve, graph) for valve in topology_service.list_valves(db)]


def get_valve(db: Session, valve_id: str) -> ValveRead:
    """The valve with this id, or HTTP 404 ``Valve not found``."""
    valve = _get_or_404(db, valve_id)
    return _to_read(valve, topology_service.load_graph(db))


def simulate_close(db: Session, valve_id: str) -> graph_adapter.IsolationResult:
    """Return the isolation result of closing the valve. Writes nothing.

    HTTP 404 ``Valve not found`` when the valve does not exist.
    """
    _get_or_404(db, valve_id)
    return graph_adapter.simulate_valve(topology_service.load_graph(db), valve_id)


# --------------------------------------------------------------------------
# Mutations
# --------------------------------------------------------------------------
async def toggle(db: Session, valve_id: str, incident_id: int | None = None) -> ValveRead:
    """Flip the valve between ``open`` and ``closed`` and return it.

    When ``incident_id`` is given, a ``valve_action`` history entry (valve id
    and action ``opened`` or ``closed``) is written in the same transaction.
    After the commit the service broadcasts ``valve.updated`` and, when any
    node or edge status changed, ``topology.updated``.

    HTTP 404 ``Valve not found`` or ``Incident not found`` before any change.
    """
    valve = _get_or_404(db, valve_id)
    if incident_id is not None and db.get(Incident, incident_id) is None:
        raise HTTPException(status_code=404, detail="Incident not found")

    before = topology_service.snapshot_statuses(db)

    new_state = CLOSED if valve.state == OPEN else OPEN
    valve.state = new_state
    db.add(valve)
    if incident_id is not None:
        history_service.record(
            db,
            incident_id,
            "valve_action",
            {
                "valve_id": valve.id,
                "action": "closed" if new_state == CLOSED else "opened",
            },
        )

    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise

    after = topology_service.snapshot_statuses(db)
    updated = _to_read(valve, topology_service.load_graph(db))

    await live.broadcast("valve.updated", valve_payload(updated))
    await publish_topology_diff(before, after)
    return updated
