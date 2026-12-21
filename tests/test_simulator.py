"""Scenario and WebSocket integration tests for the fault simulator.

Covers ``/api/simulator/*`` (Requirements 11 and 12) and the simulator's
Live_Events (Requirements 13.2, 13.6, 13.7).
"""

from __future__ import annotations

from typing import Any

import pytest

from services.live_manager import live

TRIGGER = "/api/simulator/mainline-b-rupture"
RESET = "/api/simulator/reset"
STATUS = "/api/simulator/status"

WING_B_BUILDINGS = {"WB", "B1", "B2", "B3"}
HEALTHY_WING_A = {"WA", "A1", "A2"}
SCENARIO_BUILDINGS = {"B1", "B2", "B3"}


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
@pytest.fixture
def events(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict[str, Any] | None]]:
    """Record every broadcast Live_Event instead of sending it."""
    captured: list[tuple[str, dict[str, Any] | None]] = []

    async def fake_broadcast(event: str, data: dict[str, Any] | None = None) -> None:
        captured.append((event, data))

    monkeypatch.setattr(live, "broadcast", fake_broadcast)
    return captured


def _trigger(client) -> dict[str, Any]:
    response = client.post(TRIGGER)
    assert response.status_code == 200, response.text
    return response.json()


def _reset(client) -> dict[str, Any]:
    response = client.post(RESET)
    assert response.status_code == 200, response.text
    return response.json()


def _reports(client) -> list[dict[str, Any]]:
    response = client.get("/api/reports")
    assert response.status_code == 200
    return response.json()


def _incidents(client) -> list[dict[str, Any]]:
    response = client.get("/api/incidents")
    assert response.status_code == 200
    return response.json()


def _node_statuses(client) -> dict[str, str]:
    body = client.get("/api/topology").json()
    return {node["id"]: node["data"]["status"] for node in body["nodes"]}


def _edge_statuses(client) -> dict[str, str]:
    body = client.get("/api/topology").json()
    return {edge["id"]: edge["data"]["status"] for edge in body["edges"]}


def _manual_report(client) -> dict[str, Any]:
    response = client.post(
        "/api/reports",
        json={
            "building_id": "A1",
            "report_type": "leak",
            "description": "Manual leak report",
            "reporter_name": "Asha",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _assert_clean_idle(client) -> None:
    status = client.get(STATUS).json()
    assert status == {"state": "idle", "incident_id": None}
    assert _reports(client) == []
    assert _incidents(client) == []
    assert {v["state"] for v in client.get("/api/valves").json()} == {"open"}
    assert {c["availability"] for c in client.get("/api/crews").json()} == {"available"}
    assert set(_node_statuses(client).values()) == {"healthy"}
    assert set(_edge_statuses(client).values()) == {"healthy"}


def _run_summary(client) -> dict[str, Any]:
    """Trigger the scenario and describe its content without run-specific ids."""
    result = _trigger(client)
    reports = _reports(client)
    incidents = _incidents(client)
    return {
        "report_count": len(result["report_ids"]),
        "buildings": sorted(r["building_id"] for r in reports),
        "types": sorted(r["report_type"] for r in reports),
        "statuses": {r["status"] for r in reports},
        "incident_count": len(incidents),
        "root_cause": result["root_cause"],
        "recommended_valve_id": result["recommended_valve_id"],
        "state": client.get(STATUS).json()["state"],
    }


# --------------------------------------------------------------------------
# Trigger: response body, reports, incident, status, topology
# --------------------------------------------------------------------------
def test_trigger_returns_incident_nine_reports_root_cause_and_valve(client) -> None:
    body = _trigger(client)
    assert isinstance(body["incident_id"], int)
    assert len(body["report_ids"]) == 9
    assert len(set(body["report_ids"])) == 9
    assert body["root_cause"]["root_cause_id"] == "P5"
    assert body["root_cause"]["root_cause_type"] == "pipe"
    assert body["root_cause"]["label"] == "Branch B Leak"
    assert 0.0 <= body["root_cause"]["confidence"] <= 1.0
    assert body["recommended_valve_id"] == "V3"


def test_trigger_creates_nine_merged_simulator_reports_in_wing_b(client) -> None:
    body = _trigger(client)
    reports = _reports(client)
    assert len(reports) == 9
    assert sorted(r["id"] for r in reports) == sorted(body["report_ids"])
    assert {r["building_id"] for r in reports} == SCENARIO_BUILDINGS
    for building_id in SCENARIO_BUILDINGS:
        assert sum(r["building_id"] == building_id for r in reports) == 3
    assert {r["source"] for r in reports} == {"simulator"}
    assert {r["status"] for r in reports} == {"merged"}
    assert {r["incident_id"] for r in reports} == {body["incident_id"]}


def test_trigger_creates_exactly_one_incident_linking_all_reports(client) -> None:
    body = _trigger(client)
    incidents = _incidents(client)
    assert len(incidents) == 1
    summary = incidents[0]
    assert summary["id"] == body["incident_id"]
    assert summary["source"] == "simulator"
    assert summary["root_cause_id"] == "P5"
    assert summary["root_cause_label"] == "Branch B Leak"
    assert summary["recommended_valve_id"] == "V3"

    detail = client.get(f"/api/incidents/{body['incident_id']}").json()
    assert sorted(r["id"] for r in detail["reports"]) == sorted(body["report_ids"])


def test_status_is_completed_with_incident_id_after_trigger(client) -> None:
    assert client.get(STATUS).json() == {"state": "idle", "incident_id": None}
    body = _trigger(client)
    response = client.get(STATUS)
    assert response.status_code == 200
    assert response.json() == {"state": "completed", "incident_id": body["incident_id"]}


def test_topology_after_run_shows_fault_on_p5_and_v3_open(client) -> None:
    _trigger(client)
    nodes = _node_statuses(client)
    edges = _edge_statuses(client)

    assert edges["P5"] == "fault"
    assert nodes["V3"] == "healthy"
    topology_valves = {
        n["id"]: n["data"]["state"]
        for n in client.get("/api/topology").json()["nodes"]
        if n["type"] == "valve"
    }
    assert topology_valves["V3"] == "open"
    for node_id in HEALTHY_WING_A:
        assert nodes[node_id] == "healthy", node_id
    for node_id in WING_B_BUILDINGS:
        assert nodes[node_id] != "starved", node_id
    assert "starved" not in nodes.values()


# --------------------------------------------------------------------------
# Second trigger
# --------------------------------------------------------------------------
def test_second_trigger_returns_409_and_creates_nothing(client) -> None:
    first = _trigger(client)
    response = client.post(TRIGGER)
    assert response.status_code == 409
    assert "detail" in response.json()

    assert len(_reports(client)) == 9
    incidents = _incidents(client)
    assert [i["id"] for i in incidents] == [first["incident_id"]]
    assert client.get(STATUS).json() == {
        "state": "completed",
        "incident_id": first["incident_id"],
    }


def test_rejected_trigger_broadcasts_nothing(client, events) -> None:
    _trigger(client)
    events.clear()
    assert client.post(TRIGGER).status_code == 409
    assert events == []


# --------------------------------------------------------------------------
# Reset
# --------------------------------------------------------------------------
def test_reset_after_run_restores_clean_idle_state(client) -> None:
    _trigger(client)
    body = _reset(client)
    assert body == {"state": "idle", "incident_id": None}
    _assert_clean_idle(client)


def test_reset_reopens_valves_and_releases_crews_after_manual_actions(client) -> None:
    body = _trigger(client)

    toggled = client.post("/api/valves/V3/toggle")
    assert toggled.status_code == 200, toggled.text
    assert client.get("/api/valves/V3").json()["state"] == "closed"

    crew_id = client.get("/api/crews").json()[0]["id"]
    assigned = client.post(
        f"/api/incidents/{body['incident_id']}/assign-crew", json={"crew_id": crew_id}
    )
    assert assigned.status_code == 200, assigned.text
    assert client.get("/api/crews?availability=assigned").json() != []

    _reset(client)
    _assert_clean_idle(client)


def test_reset_while_idle_returns_200_and_keeps_manual_reports(client) -> None:
    manual = _manual_report(client)
    body = _reset(client)
    assert body == {"state": "idle", "incident_id": None}

    reports = _reports(client)
    assert [r["id"] for r in reports] == [manual["id"]]
    assert reports[0]["status"] == "open"
    assert reports[0]["source"] == "manual"
    assert client.get(STATUS).json() == {"state": "idle", "incident_id": None}


def test_reset_after_run_keeps_manual_reports(client) -> None:
    manual = _manual_report(client)
    _trigger(client)
    _reset(client)
    reports = _reports(client)
    assert [r["id"] for r in reports] == [manual["id"]]
    assert reports[0]["source"] == "manual"
    assert _incidents(client) == []


def test_reset_while_idle_reopens_closed_valves(client) -> None:
    assert client.post("/api/valves/V1/toggle").status_code == 200
    assert client.get("/api/valves/V1").json()["state"] == "closed"
    _reset(client)
    assert client.get("/api/valves/V1").json()["state"] == "open"
    assert set(_node_statuses(client).values()) == {"healthy"}


def test_second_run_after_reset_gives_the_same_content(client) -> None:
    first = _run_summary(client)
    _reset(client)
    second = _run_summary(client)

    assert first == second
    assert second["report_count"] == 9
    assert second["incident_count"] == 1
    assert second["root_cause"]["label"] == "Branch B Leak"
    assert second["recommended_valve_id"] == "V3"
    assert second["statuses"] == {"merged"}
    assert second["state"] == "completed"
    assert len(_reports(client)) == 9


# --------------------------------------------------------------------------
# Live events (recorded broadcasts)
# --------------------------------------------------------------------------
def _names(events: list[tuple[str, dict[str, Any] | None]]) -> list[str]:
    return [name for name, _ in events]


def test_run_broadcasts_state_reports_incident_and_topology(client, events) -> None:
    body = _trigger(client)
    names = _names(events)

    states = [data for name, data in events if name == "simulation.state_changed"]
    assert states[0] == {"state": "running", "incident_id": None}
    assert states[-1] == {"state": "completed", "incident_id": body["incident_id"]}
    assert names[0] == "simulation.state_changed"
    assert names[-1] == "simulation.state_changed"

    created = [data for name, data in events if name == "report.created"]
    assert len(created) == 9
    assert sorted(r["id"] for r in created) == sorted(body["report_ids"])
    assert {r["source"] for r in created} == {"simulator"}

    incident_events = [data for name, data in events if name == "incident.created"]
    assert len(incident_events) == 1
    assert incident_events[0]["id"] == body["incident_id"]

    # The reports come before the incident, and the incident before "completed".
    last_report = max(i for i, n in enumerate(names) if n == "report.created")
    incident_at = names.index("incident.created")
    assert last_report < incident_at < len(names) - 1

    topology = [data for name, data in events if name == "topology.updated"]
    assert topology, "expected a topology.updated event"
    assert any(update["edges"].get("P5") == "fault" for update in topology)


def test_reset_broadcasts_idle_state_and_topology_recovery(client, events) -> None:
    _trigger(client)
    events.clear()
    _reset(client)

    states = [data for name, data in events if name == "simulation.state_changed"]
    assert states == [{"state": "idle", "incident_id": None}]
    assert _names(events)[-1] == "simulation.state_changed"

    topology = [data for name, data in events if name == "topology.updated"]
    assert any(update["edges"].get("P5") == "healthy" for update in topology)


def test_reset_while_idle_broadcasts_idle_state(client, events) -> None:
    _reset(client)
    states = [data for name, data in events if name == "simulation.state_changed"]
    assert states == [{"state": "idle", "incident_id": None}]


# --------------------------------------------------------------------------
# Real WebSocket client
# --------------------------------------------------------------------------
def test_websocket_client_receives_report_created_from_http_post(client) -> None:
    with client.websocket_connect("/ws/live") as ws:
        greeting = ws.receive_json()
        assert greeting["event"] == "connection.established"
        assert greeting["data"] == {"simulation_state": "idle"}

        created = _manual_report(client)

        message = ws.receive_json()
    assert message["event"] == "report.created"
    assert message["data"]["id"] == created["id"]
    assert message["data"]["building_id"] == "A1"
    assert message["timestamp"].endswith("Z")
