"""Example tests for the ``/api/topology`` endpoints."""

from __future__ import annotations

from sqlalchemy import update

from models import Valve

NODE_TYPES = {"tank", "junction", "building", "wing", "valve"}


def _nodes_by_id(body: dict) -> dict[str, dict]:
    return {node["id"]: node for node in body["nodes"]}


def test_topology_has_seeded_shape(client) -> None:
    response = client.get("/api/topology")
    assert response.status_code == 200
    body = response.json()
    assert len(body["nodes"]) == 12
    assert len(body["edges"]) == 11

    for node in body["nodes"]:
        assert isinstance(node["id"], str)
        assert node["type"] in NODE_TYPES
        assert isinstance(node["label"], str)
        assert set(node["position"]) == {"x", "y"}
        assert "status" in node["data"]
        if node["type"] == "valve":
            assert node["data"]["state"] in {"open", "closed"}
        else:
            assert "state" not in node["data"]

    for edge in body["edges"]:
        assert isinstance(edge["id"], str)
        assert isinstance(edge["source"], str)
        assert isinstance(edge["target"], str)
        assert "status" in edge["data"]


def test_topology_node_types_and_valve_states(client) -> None:
    nodes = _nodes_by_id(client.get("/api/topology").json())
    assert nodes["T1"]["type"] == "tank"
    assert nodes["J1"]["type"] == "junction"
    assert nodes["WA"]["type"] == "wing"
    assert nodes["WB"]["type"] == "wing"
    for building_id in ("A1", "A2", "B1", "B2", "B3"):
        assert nodes[building_id]["type"] == "building"
    for valve_id in ("V1", "V2", "V3"):
        assert nodes[valve_id]["type"] == "valve"
        assert nodes[valve_id]["data"]["state"] == "open"
    assert nodes["B1"]["position"] == {"x": 480, "y": 520}


def test_all_statuses_healthy_on_fresh_database(client) -> None:
    body = client.get("/api/topology").json()
    assert {node["data"]["status"] for node in body["nodes"]} == {"healthy"}
    assert {edge["data"]["status"] for edge in body["edges"]} == {"healthy"}


def test_tanks_endpoint(client) -> None:
    response = client.get("/api/topology/tanks")
    assert response.status_code == 200
    tanks = response.json()
    assert len(tanks) == 1
    assert tanks[0]["id"] == "T1"
    assert tanks[0]["capacity_litres"] == 50000


def test_pipes_endpoint(client) -> None:
    response = client.get("/api/topology/pipes")
    assert response.status_code == 200
    pipes = response.json()
    assert len(pipes) == 11
    assert [pipe["id"] for pipe in pipes] == [f"P{i}" for i in range(1, 12)]
    p5 = next(pipe for pipe in pipes if pipe["id"] == "P5")
    assert (p5["source_id"], p5["target_id"]) == ("V3", "WB")


def test_valves_endpoint(client) -> None:
    response = client.get("/api/topology/valves")
    assert response.status_code == 200
    valves = response.json()
    assert [valve["id"] for valve in valves] == ["V1", "V2", "V3"]
    assert {valve["state"] for valve in valves} == {"open"}


def test_buildings_endpoint(client) -> None:
    response = client.get("/api/topology/buildings")
    assert response.status_code == 200
    buildings = response.json()
    assert len(buildings) == 7
    assert {b["id"] for b in buildings} == {"WA", "WB", "A1", "A2", "B1", "B2", "B3"}
    by_id = {b["id"]: b for b in buildings}
    assert by_id["WA"]["kind"] == "wing"
    assert by_id["A2"]["kind"] == "lab"
    assert by_id["B3"]["kind"] == "hostel"
    assert by_id["B1"]["is_academic"] is True
    assert by_id["B3"]["is_academic"] is False


def test_closing_v3_isolates_valve_and_starves_branch_b(client, db_session) -> None:
    db_session.execute(update(Valve).where(Valve.id == "V3").values(state="closed"))
    db_session.commit()

    body = client.get("/api/topology").json()
    nodes = _nodes_by_id(body)

    assert nodes["V3"]["data"]["status"] == "isolated"
    assert nodes["V3"]["data"]["state"] == "closed"
    for starved in ("WB", "B1", "B2", "B3"):
        assert nodes[starved]["data"]["status"] == "starved", starved
    for healthy in ("T1", "V1", "J1", "V2", "WA", "A1", "A2"):
        assert nodes[healthy]["data"]["status"] == "healthy", healthy

    edges = {edge["id"]: edge["data"]["status"] for edge in body["edges"]}
    for isolated in ("P4", "P5", "P9", "P10", "P11"):
        assert edges[isolated] == "isolated", isolated
    for healthy in ("P1", "P2", "P3", "P6", "P7", "P8"):
        assert edges[healthy] == "healthy", healthy
