"""Mock graph engine used when Member 1's engine is unavailable or invalid.

Both functions are pure and operate on the graph dictionary described in
``services.network_graph``. Results match ``RootCauseResult`` and
``IsolationResult`` from the design.
"""

from __future__ import annotations

import copy
import re

from services.network_graph import supplied_nodes, supply_path

Graph = dict

_LIFT_TYPES = ("building", "valve")


def _lowest_common_ancestor(paths: list[list[str]]) -> tuple[list[str], str]:
    """Return ``(path_to_lca, lca_id)`` for non-empty root-to-node paths."""
    common = list(paths[0])
    for path in paths[1:]:
        limit = 0
        for a, b in zip(common, path):
            if a != b:
                break
            limit += 1
        common = common[:limit]
    return common, common[-1]


def _label_for(node: dict, path_to_node: list[str], nodes: dict[str, dict]) -> str:
    node_type = node.get("type")
    label = node.get("label") or node["id"]
    if node_type == "wing":
        match = re.match(r"^\s*Wing\s+(.+?)\s*$", label, flags=re.IGNORECASE)
        if match:
            return f"Branch {match.group(1)} Leak"
    elif node_type == "junction":
        ancestors = path_to_node[:-1]
        if not any(nodes[a].get("type") == "junction" for a in ancestors if a in nodes):
            return "Mainline Leak"
    return f"{label} Feed Leak"


def mock_find_root_cause(graph: Graph, reports: list[dict]) -> dict:
    """Locate the most likely root cause of a set of reports.

    Takes the lowest common ancestor of the reported buildings in the supply
    tree, lifts it to a wing or junction when it is a building or valve, and
    returns the pipe that feeds that node.
    """
    nodes = {n["id"]: n for n in graph.get("nodes", [])}
    edges = graph.get("edges", [])

    paths: list[list[str]] = []
    for report in reports:
        path = supply_path(graph, report.get("building_id"))
        if path:
            paths.append(path)

    confidence = min(0.95, 0.5 + 0.05 * len(reports))

    if not paths:
        tanks = [n for n in graph.get("nodes", []) if n.get("type") == "tank"]
        tank = tanks[0] if tanks else None
        if tank is None:
            return {
                "root_cause_id": "",
                "root_cause_type": "node",
                "label": "Unknown Leak",
                "confidence": confidence,
            }
        return {
            "root_cause_id": tank["id"],
            "root_cause_type": "node",
            "label": f"{tank.get('label') or tank['id']} Feed Leak",
            "confidence": confidence,
        }

    path, node_id = _lowest_common_ancestor(paths)
    while len(path) > 1 and nodes[node_id].get("type") in _LIFT_TYPES:
        path = path[:-1]
        node_id = path[-1]

    node = nodes[node_id]
    label = _label_for(node, path, nodes)

    if len(path) > 1:
        parent = path[-2]
        for edge in edges:
            if edge["source"] == parent and edge["target"] == node_id:
                return {
                    "root_cause_id": edge["id"],
                    "root_cause_type": "pipe",
                    "label": label,
                    "confidence": confidence,
                }

    # The node is a tank (or has no feeding pipe): blame the node itself.
    return {
        "root_cause_id": node_id,
        "root_cause_type": "node",
        "label": label,
        "confidence": confidence,
    }


def mock_simulate_valve(graph: Graph, valve_id: str) -> dict:
    """Simulate closing ``valve_id`` on top of the valves already closed.

    The input graph is not modified. Every non-valve node is reported as
    either starved or unaffected; ``impact_count`` counts starved nodes of
    type ``wing`` or ``building``.
    """
    sim = copy.deepcopy(graph)
    found = False
    for node in sim.get("nodes", []):
        if node["id"] == valve_id:
            if node.get("type") != "valve":
                raise ValueError(f"{valve_id} is not a valve")
            node["state"] = "closed"
            found = True
    if not found:
        raise ValueError(f"Unknown valve {valve_id}")

    supplied = supplied_nodes(sim)
    starved: list[str] = []
    unaffected: list[str] = []
    impact = 0
    for node in sim.get("nodes", []):
        if node.get("type") == "valve":
            continue
        if node["id"] in supplied:
            unaffected.append(node["id"])
        else:
            starved.append(node["id"])
            if node.get("type") in ("wing", "building"):
                impact += 1

    return {
        "valve_id": valve_id,
        "starved_nodes": starved,
        "unaffected_nodes": unaffected,
        "impact_count": impact,
    }
