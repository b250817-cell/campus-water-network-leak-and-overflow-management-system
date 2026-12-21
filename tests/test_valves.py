"""Example tests for the ``/api/valves`` endpoints, topology effects and events."""

from __future__ import annotations

from typing import Any

import pytest

from services.live_manager import live

STARVED_BY_V3 = {"WB", "B1", "B2", "B3"}
HEALTHY_WING_A = {"WA", "A1", "A2"}


@pytest.fixture
def events(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict[str, Any] | None]]:
    """Record every broadcast Live_Event instead of sending it."""
    captured: list[tuple[str, dict[str, Any] | None]] = []

    async def fake_broadcast(event: str, data: dict[str, Any] | None = None) -> None:
        captured.append((event, data))

    monkeypatch.setattr(live, "broadcast", fake_broadcast)
    return captured


def _node_statuses(client) -> dict[str, str]:
    response = client.get("/api/topology")
    assert response.status_code == 200
    return {node["id"]: node["data"]["status"] for node in response.json()["nodes"]}


def _create_incident(client) -> int:
    """Create reports in B1, B2, B3 and an incident from them."""
    report_ids = []
    for building_id in ("B1", "B2", "B3"):
        response = client.post(
            "/api/reports",
            json={
                "building_id": building_id,
                "report_type": "low_pressure",
                "description": "No water",
                "reporter_name": "Asha",
            },
        )
        assert response.status_code == 201, response.text
        report_ids.append(response.json()["id"])
    response = client.post(
        "/api/incidents", json={"title": "Branch B outage", "report_ids": report_ids}
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


# --------------------------------------------------------------------------
# List and get
# --------------------------------------------------------------------------
def test_list_returns_three_valves_with_controlled_nodes(client) -> None:
    response = client.get("/api/valves")
    assert response.status_code == 200
    valves = response.json()
    assert [v["id"] for v in valves] == ["V1", "V2", "V3"]
    for valve in valves:
        assert set(valve) == {"id", "label", "state", "controlled_nodes"}
        assert valve["state"] == "open"
        assert isinstance(valve["label"], str) and valve["label"]
        assert isinstance(valve["controlled_nodes"], list)
    by_id = {v["id"]: v for v in valves}
    assert STARVED_BY_V3 <= set(by_id["V3"]["controlled_nodes"])
    assert HEALTHY_WING_A.isdisjoint(by_id["V3"]["controlled_nodes"])


def test_get_returns_one_valve(client) -> None:
    response = client.get("/api/valves/V3")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "V3"
    assert body["state"] == "open"
    assert STARVED_BY_V3 <= set(body["controlled_nodes"])


# --------------------------------------------------------------------------
# Toggle
# --------------------------------------------------------------------------
def test_toggle_flips_state_and_persists(client) -> None:
    response = client.post("/api/valves/V3/toggle")
    assert response.status_code == 200
    assert response.json()["id"] == "V3"
    assert response.json()["state"] == "closed"
    assert client.get("/api/valves/V3").json()["state"] == "closed"
    assert {v["id"]: v["state"] for v in client.get("/api/valves").json()} == {
        "V1": "open",
        "V2": "open",
        "V3": "closed",
    }

    response = client.post("/api/valves/V3/toggle")
    assert response.status_code == 200
    assert response.json()["state"] == "open"
    assert client.get("/api/valves/V3").json()["state"] == "open"


def test_closing_v3_changes_topology_statuses(client) -> None:
    assert set(_node_statuses(client).values()) == {"healthy"}

    client.post("/api/valves/V3/toggle")
    statuses = _node_statuses(client)
    assert statuses["V3"] == "isolated"
    for node_id in STARVED_BY_V3:
        assert statuses[node_id] == "starved", node_id
    for node_id in HEALTHY_WING_A:
        assert statuses[node_id] == "healthy", node_id

    client.post("/api/valves/V3/toggle")
    assert set(_node_statuses(client).values()) == {"healthy"}


# --------------------------------------------------------------------------
# Simulate close
# --------------------------------------------------------------------------
def test_simulate_close_reports_impact_without_changing_anything(client) -> None:
    topology_before = client.get("/api/topology").json()
    valves_before = client.get("/api/valves").json()

    response = client.post("/api/valves/V3/simulate-close")
    assert response.status_code == 200
    body = response.json()
    assert body["valve_id"] == "V3"
    assert set(body["starved_nodes"]) == STARVED_BY_V3
    assert body["impact_count"] == 4
    assert HEALTHY_WING_A <= set(body["unaffected_nodes"])
    assert STARVED_BY_V3.isdisjoint(body["unaffected_nodes"])

    assert client.get("/api/valves/V3").json()["state"] == "open"
    assert client.get("/api/valves").json() == valves_before
    assert client.get("/api/topology").json() == topology_before


def test_simulate_close_accepts_a_body_and_writes_no_history(client) -> None:
    incident_id = _create_incident(client)
    before = client.get(f"/api/incidents/{incident_id}/history").json()

    response = client.post(
        "/api/valves/V3/simulate-close", json={"incident_id": incident_id}
    )
    assert response.status_code == 200
    assert client.get(f"/api/incidents/{incident_id}/history").json() == before
    assert client.get("/api/valves/V3").json()["state"] == "open"


# --------------------------------------------------------------------------
# History
# --------------------------------------------------------------------------
def test_toggle_with_incident_id_records_valve_action_history(client) -> None:
    incident_id = _create_incident(client)

    response = client.post("/api/valves/V3/toggle", json={"incident_id": incident_id})
    assert response.status_code == 200
    assert response.json()["state"] == "closed"

    history = client.get(f"/api/incidents/{incident_id}/history")
    assert history.status_code == 200
    actions = [e for e in history.json() if e["kind"] == "valve_action"]
    assert len(actions) == 1
    assert actions[0]["incident_id"] == incident_id
    assert actions[0]["details"]["valve_id"] == "V3"
    assert actions[0]["details"]["action"] == "closed"

    client.post("/api/valves/V3/toggle", json={"incident_id": incident_id})
    actions = [
        e
        for e in client.get(f"/api/incidents/{incident_id}/history").json()
        if e["kind"] == "valve_action"
    ]
    assert [a["details"]["action"] for a in actions] == ["closed", "opened"]


def test_toggle_without_incident_id_writes_no_history(client) -> None:
    incident_id = _create_incident(client)
    before = client.get(f"/api/incidents/{incident_id}/history").json()
    client.post("/api/valves/V3/toggle")
    assert client.get(f"/api/incidents/{incident_id}/history").json() == before


def test_toggle_with_unknown_incident_returns_404_and_leaves_valve_unchanged(
    client, events
) -> None:
    events.clear()
    response = client.post("/api/valves/V3/toggle", json={"incident_id": 9999})
    assert response.status_code == 404
    assert "detail" in response.json()
    assert client.get("/api/valves/V3").json()["state"] == "open"
    assert set(_node_statuses(client).values()) == {"healthy"}
    assert events == []


# --------------------------------------------------------------------------
# Live events
# --------------------------------------------------------------------------
def test_toggle_broadcasts_valve_updated_and_topology_updated(client, events) -> None:
    response = client.post("/api/valves/V3/toggle")
    body = response.json()

    names = [name for name, _ in events]
    assert names.count("valve.updated") == 1
    assert names.count("topology.updated") == 1
    valve_data = next(data for name, data in events if name == "valve.updated")
    assert valve_data == body

    diff = next(data for name, data in events if name == "topology.updated")
    assert diff["nodes"]["V3"] == "isolated"
    for node_id in STARVED_BY_V3:
        assert diff["nodes"][node_id] == "starved"
    assert HEALTHY_WING_A.isdisjoint(diff["nodes"])

    events.clear()
    client.post("/api/valves/V3/toggle")
    diff = next(data for name, data in events if name == "topology.updated")
    assert diff["nodes"]["V3"] == "healthy"
    for node_id in STARVED_BY_V3:
        assert diff["nodes"][node_id] == "healthy"


def test_simulate_close_and_reads_broadcast_nothing(client, events) -> None:
    client.get("/api/valves")
    client.get("/api/valves/V3")
    client.post("/api/valves/V3/simulate-close")
    assert events == []


# --------------------------------------------------------------------------
# Errors
# --------------------------------------------------------------------------
def test_unknown_valve_returns_404_with_detail(client, events) -> None:
    responses = [
        client.get("/api/valves/V99"),
        client.post("/api/valves/V99/toggle"),
        client.post("/api/valves/V99/simulate-close"),
    ]
    for response in responses:
        assert response.status_code == 404
        assert "detail" in response.json()
    assert events == []
