"""Dashboard service: build the summary returned by ``GET /api/dashboard/summary``.

Counts come from the stored rows. Starved nodes and critical alerts come from
the statuses derived on every call (Requirements 14.7 and 14.8).
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import Incident, Report, SimulationState, Valve
from schemas.common import SimulationState as SimulationStateEnum
from schemas.dashboard import CriticalAlert, DashboardSummary
from services.network_graph import STARVED
from services.topology_service import load_graph, snapshot_statuses


def _count(db: Session, model, *conditions) -> int:
    stmt = select(func.count()).select_from(model).where(*conditions)
    return int(db.execute(stmt).scalar_one())


def get_summary(db: Session) -> DashboardSummary:
    """Return the dashboard counters, the simulation state, and critical alerts."""
    open_reports = _count(db, Report, Report.status == "open")
    active_incidents = _count(db, Incident, Incident.status != "resolved")
    closed_valves = _count(db, Valve, Valve.state == "closed")

    graph = load_graph(db)
    node_status, _edge_status = snapshot_statuses(db)

    starved_ids = {node_id for node_id, status in node_status.items() if status == STARVED}

    critical_alerts = [
        CriticalAlert(building_id=node["id"], label=node["label"], status=STARVED)
        for node in graph["nodes"]
        if node["type"] == "building"
        and node.get("is_academic")
        and node["id"] in starved_ids
    ]

    state_row = db.get(SimulationState, 1)
    state = state_row.state if state_row is not None else SimulationStateEnum.idle.value

    return DashboardSummary(
        open_reports=open_reports,
        active_incidents=active_incidents,
        closed_valves=closed_valves,
        starved_nodes=len(starved_ids),
        simulation_state=state,
        critical_alerts=critical_alerts,
    )
