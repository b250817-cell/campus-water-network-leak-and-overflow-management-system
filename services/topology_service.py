"""Topology service: load the graph from the database and derive statuses.

Statuses are never stored. They are computed on every read from the valve
states and from the root causes of incidents that are not ``resolved``
(Requirement 7.9).
"""

from __future__ import annotations

import re
from typing import Any, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Building, Incident, Junction, Pipe, Tank, Valve
from schemas.topology import (
    Position,
    TopologyEdge,
    TopologyEdgeData,
    TopologyNode,
    TopologyNodeData,
    TopologyResponse,
)
from services.network_graph import derive_statuses

Graph = dict
StatusSnapshot = tuple[dict[str, str], dict[str, str]]


def _natural_key(identifier: str) -> list[Any]:
    """Sort key so that ``P2`` comes before ``P10``."""
    return [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", identifier)]


def _sorted(rows: Sequence[Any]) -> list[Any]:
    return sorted(rows, key=lambda row: _natural_key(row.id))


def _all(db: Session, model: Any) -> list[Any]:
    return _sorted(list(db.execute(select(model)).scalars().all()))


# --------------------------------------------------------------------------
# Graph loading
# --------------------------------------------------------------------------
def load_graph(db: Session) -> Graph:
    """Return the graph dictionary used by the status logic and the adapter.

    Nodes: ``{"id", "type", "label", "position": {"x", "y"}}`` plus ``state``
    for valves and ``is_academic`` for buildings and wings. Edges:
    ``{"id", "source", "target", "label"}``. Valve states come from the
    ``valves`` table.
    """
    nodes: list[dict[str, Any]] = []

    for tank in _all(db, Tank):
        nodes.append(
            {
                "id": tank.id,
                "type": "tank",
                "label": tank.label,
                "position": {"x": tank.pos_x, "y": tank.pos_y},
            }
        )
    for junction in _all(db, Junction):
        nodes.append(
            {
                "id": junction.id,
                "type": "junction",
                "label": junction.label,
                "position": {"x": junction.pos_x, "y": junction.pos_y},
            }
        )
    for valve in _all(db, Valve):
        nodes.append(
            {
                "id": valve.id,
                "type": "valve",
                "label": valve.label,
                "state": valve.state,
                "position": {"x": valve.pos_x, "y": valve.pos_y},
            }
        )
    for building in _all(db, Building):
        nodes.append(
            {
                "id": building.id,
                "type": "wing" if building.kind == "wing" else "building",
                "label": building.label,
                "is_academic": bool(building.is_academic),
                "position": {"x": building.pos_x, "y": building.pos_y},
            }
        )

    edges = [
        {
            "id": pipe.id,
            "source": pipe.source_id,
            "target": pipe.target_id,
            "label": pipe.label,
        }
        for pipe in _all(db, Pipe)
    ]
    return {"nodes": nodes, "edges": edges}


def active_root_cause_ids(db: Session) -> set[str]:
    """Root cause ids of all incidents whose status is not ``resolved``."""
    stmt = select(Incident.root_cause_id).where(
        Incident.status != "resolved", Incident.root_cause_id.is_not(None)
    )
    return {value for value in db.execute(stmt).scalars().all() if value}


# --------------------------------------------------------------------------
# Statuses and payload
# --------------------------------------------------------------------------
def snapshot_statuses(db: Session) -> StatusSnapshot:
    """Return ``(node_status_by_id, edge_status_by_id)`` from the database.

    Used before and after a mutation to compute ``topology.updated`` diffs.
    """
    return derive_statuses(load_graph(db), active_root_cause_ids(db))


def build_topology(db: Session) -> TopologyResponse:
    """Build the React Flow payload for ``GET /api/topology``."""
    graph = load_graph(db)
    node_status, edge_status = derive_statuses(graph, active_root_cause_ids(db))

    nodes: list[TopologyNode] = []
    for node in graph["nodes"]:
        node_type = node["type"]
        data = TopologyNodeData(
            status=node_status[node["id"]],
            state=node.get("state") if node_type == "valve" else None,
            is_academic=node.get("is_academic") if node_type == "building" else None,
        )
        nodes.append(
            TopologyNode(
                id=node["id"],
                type=node_type,
                label=node["label"],
                position=Position(**node["position"]),
                data=data,
            )
        )

    edges = [
        TopologyEdge(
            id=edge["id"],
            source=edge["source"],
            target=edge["target"],
            data=TopologyEdgeData(status=edge_status[edge["id"]], label=edge.get("label")),
        )
        for edge in graph["edges"]
    ]
    return TopologyResponse(nodes=nodes, edges=edges)


# --------------------------------------------------------------------------
# Stored-record listings
# --------------------------------------------------------------------------
def list_tanks(db: Session) -> list[Tank]:
    return _all(db, Tank)


def list_pipes(db: Session) -> list[Pipe]:
    return _all(db, Pipe)


def list_valves(db: Session) -> list[Valve]:
    return _all(db, Valve)


def list_buildings(db: Session) -> list[Building]:
    return _all(db, Building)
