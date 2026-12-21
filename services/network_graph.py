"""Pure graph logic for supply reachability and status derivation.

Functions here work on a plain graph dictionary and never touch the database:

    {
        "nodes": [{"id", "type", "label", "state"?, "is_academic"?}, ...],
        "edges": [{"id", "source", "target"}, ...],
    }

Edges are directed in the flow direction, from the tank outward. A valve node
carries ``state`` set to ``"open"`` or ``"closed"``.
"""

from __future__ import annotations

from collections import deque
from typing import Iterable

Graph = dict

HEALTHY = "healthy"
FAULT = "fault"
ISOLATED = "isolated"
STARVED = "starved"


def _node_index(graph: Graph) -> dict[str, dict]:
    return {n["id"]: n for n in graph.get("nodes", [])}


def _adjacency(graph: Graph) -> dict[str, list[str]]:
    adj: dict[str, list[str]] = {}
    for edge in graph.get("edges", []):
        adj.setdefault(edge["source"], []).append(edge["target"])
    return adj


def _is_closed_valve(node: dict | None) -> bool:
    return bool(node) and node.get("type") == "valve" and node.get("state") == "closed"


def supplied_nodes(graph: Graph) -> set[str]:
    """Return ids of nodes reachable from any tank along edge direction.

    A closed valve is reached but not expanded, so nothing behind it is
    reached through it.
    """
    nodes = _node_index(graph)
    adj = _adjacency(graph)

    reached: set[str] = set()
    queue: deque[str] = deque()
    for node in graph.get("nodes", []):
        if node.get("type") == "tank":
            reached.add(node["id"])
            queue.append(node["id"])

    while queue:
        current = queue.popleft()
        if _is_closed_valve(nodes.get(current)):
            continue
        for nxt in adj.get(current, []):
            if nxt not in reached:
                reached.add(nxt)
                queue.append(nxt)
    return reached


def derive_statuses(
    graph: Graph, root_cause_ids: Iterable[str] | None = None
) -> tuple[dict[str, str], dict[str, str]]:
    """Return ``(node_status_by_id, edge_status_by_id)``.

    Node rules:
      * a closed valve is ``isolated`` (this wins over every other rule);
      * a node or edge id in ``root_cause_ids`` is ``fault``;
      * a non-valve node that is not supplied is ``starved``;
      * otherwise ``healthy``.

    Edge rules:
      * ``fault`` if the pipe id is a root cause;
      * ``isolated`` if either endpoint is a closed valve or a starved node;
      * otherwise ``healthy``.
    """
    root_ids = set(root_cause_ids or ())
    nodes = _node_index(graph)
    supplied = supplied_nodes(graph)

    node_status: dict[str, str] = {}
    for node_id, node in nodes.items():
        if _is_closed_valve(node):
            node_status[node_id] = ISOLATED
        elif node_id in root_ids:
            node_status[node_id] = FAULT
        elif node.get("type") != "valve" and node_id not in supplied:
            node_status[node_id] = STARVED
        else:
            node_status[node_id] = HEALTHY

    edge_status: dict[str, str] = {}
    for edge in graph.get("edges", []):
        if edge["id"] in root_ids:
            edge_status[edge["id"]] = FAULT
            continue
        blocked = False
        for end in (edge["source"], edge["target"]):
            if _is_closed_valve(nodes.get(end)) or node_status.get(end) == STARVED:
                blocked = True
                break
        edge_status[edge["id"]] = ISOLATED if blocked else HEALTHY

    return node_status, edge_status


def supply_path(graph: Graph, target_id: str) -> list[str]:
    """Return node ids from a tank to ``target_id``, ignoring valve states.

    The target may be a node id or a pipe id; for a pipe, the path ends at the
    pipe's target node. The shortest path from any tank is returned. An empty
    list is returned when the target cannot be reached from a tank.
    """
    nodes = _node_index(graph)
    adj = _adjacency(graph)

    if target_id not in nodes:
        for edge in graph.get("edges", []):
            if edge["id"] == target_id:
                target_id = edge["target"]
                break
        else:
            return []

    parent: dict[str, str | None] = {}
    queue: deque[str] = deque()
    for node in graph.get("nodes", []):
        if node.get("type") == "tank":
            parent[node["id"]] = None
            queue.append(node["id"])

    while queue:
        current = queue.popleft()
        if current == target_id:
            break
        for nxt in adj.get(current, []):
            if nxt not in parent:
                parent[nxt] = current
                queue.append(nxt)

    if target_id not in parent:
        return []

    path: list[str] = []
    cursor: str | None = target_id
    while cursor is not None:
        path.append(cursor)
        cursor = parent[cursor]
    path.reverse()
    return path
