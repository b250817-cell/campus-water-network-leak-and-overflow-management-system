"""Dashboard summary and frontend-contract tests (Requirements 1.7, 13, 14).

Health, docs, the default-origin CORS preflight, the WebSocket greeting, ping
and pong, and disconnect cleanup are covered in ``test_app_basic.py`` and
``test_live_ws.py``. This module covers the dashboard summary, extra CORS
methods, snake_case keys, timestamp format, and the ``detail`` error field.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any, Iterator

import pytest

ORIGIN = "http://localhost:5173"
SNAKE_CASE = re.compile(r"^[a-z][a-z0-9]*(_[a-z0-9]+)*$")

ZERO_SUMMARY = {
    "open_reports": 0,
    "active_incidents": 0,
    "closed_valves": 0,
    "starved_nodes": 0,
    "simulation_state": "idle",
    "critical_alerts": [],
}


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def _summary(client) -> dict[str, Any]:
    response = client.get("/api/dashboard/summary")
    assert response.status_code == 200, response.text
    return response.json()


def _create_report(client, building_id: str = "B1", report_type: str = "leak") -> dict:
    response = client.post(
        "/api/reports",
        json={
            "building_id": building_id,
            "report_type": report_type,
            "description": "Water on the floor",
            "reporter_name": "Asha",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_incident(client, report_ids: list[int]) -> dict:
    response = client.post(
        "/api/incidents", json={"title": "Test incident", "report_ids": report_ids}
    )
    assert response.status_code == 201, response.text
    return response.json()


def _walk_keys(value: Any, path: str = "$") -> Iterator[tuple[str, str]]:
    """Yield (path, key) for every JSON object key, recursively."""
    if isinstance(value, dict):
        for key, child in value.items():
            yield path, key
            yield from _walk_keys(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _walk_keys(child, f"{path}[{index}]")


def _assert_snake_case(body: Any, source: str) -> None:
    bad = [(p, k) for p, k in _walk_keys(body) if not SNAKE_CASE.match(k)]
    assert not bad, f"{source} has non snake_case keys: {bad}"


def _assert_utc_iso(value: Any) -> None:
    assert isinstance(value, str), value
    assert value.endswith("Z"), value
    parsed = datetime.fromisoformat(value[:-1] + "+00:00")
    assert parsed.utcoffset() == timedelta(0)


# --------------------------------------------------------------------------
# Dashboard summary
# --------------------------------------------------------------------------
def test_summary_on_fresh_database_is_all_zero(client) -> None:
    assert _summary(client) == ZERO_SUMMARY


def test_summary_counts_open_reports(client) -> None:
    first = _create_report(client, "B1")
    second = _create_report(client, "A1", "overflow")
    assert _summary(client)["open_reports"] == 2

    # Merging reports into an incident removes them from the open count.
    _create_incident(client, [first["id"], second["id"]])
    summary = _summary(client)
    assert summary["open_reports"] == 0
    assert summary["active_incidents"] == 1


def test_summary_when_v3_is_closed_lists_starved_academic_buildings(client) -> None:
    response = client.post("/api/valves/V3/toggle")
    assert response.status_code == 200

    summary = _summary(client)
    assert summary["closed_valves"] == 1
    assert summary["starved_nodes"] == 4  # WB, B1, B2, B3
    assert summary["open_reports"] == 0
    assert summary["active_incidents"] == 0
    assert summary["simulation_state"] == "idle"

    alert_ids = {alert["building_id"] for alert in summary["critical_alerts"]}
    assert alert_ids == {"B1", "B2"}  # B3 is a hostel and WB is a wing
    for alert in summary["critical_alerts"]:
        assert alert["status"] == "starved"
        assert alert["label"]

    client.post("/api/valves/V3/toggle")
    assert _summary(client) == ZERO_SUMMARY


def test_summary_after_scenario_and_after_reset(client) -> None:
    response = client.post("/api/simulator/mainline-b-rupture")
    assert response.status_code == 200, response.text

    summary = _summary(client)
    assert summary["active_incidents"] == 1
    assert summary["simulation_state"] == "completed"
    assert summary["open_reports"] == 0  # all nine reports are merged
    assert summary["closed_valves"] == 0  # V3 stays open for the operator

    response = client.post("/api/simulator/reset")
    assert response.status_code == 200
    assert _summary(client) == ZERO_SUMMARY


# --------------------------------------------------------------------------
# CORS (Requirement 14.2)
# --------------------------------------------------------------------------
@pytest.mark.parametrize("method", ["PATCH", "DELETE", "PUT"])
def test_cors_preflight_allows_method(client, method: str) -> None:
    response = client.options(
        "/api/reports/1",
        headers={
            "Origin": ORIGIN,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN
    allowed = {m.strip() for m in response.headers["access-control-allow-methods"].split(",")}
    assert method in allowed


def test_cors_headers_present_on_simple_request(client) -> None:
    response = client.get("/api/dashboard/summary", headers={"Origin": ORIGIN})
    assert response.headers["access-control-allow-origin"] == ORIGIN


# --------------------------------------------------------------------------
# snake_case keys (Requirement 14.3)
# --------------------------------------------------------------------------
READ_ENDPOINTS = [
    "/api/topology",
    "/api/reports",
    "/api/incidents",
    "/api/valves",
    "/api/crews",
    "/api/dashboard/summary",
]


@pytest.mark.parametrize("path", READ_ENDPOINTS)
def test_json_keys_are_snake_case_on_fresh_database(client, path: str) -> None:
    _create_report(client)  # so the reports list is not empty
    response = client.get(path)
    assert response.status_code == 200
    _assert_snake_case(response.json(), path)


@pytest.fixture
def populated(client) -> dict[str, Any]:
    """Run the scenario and assign a crew, so every payload has rich content."""
    result = client.post("/api/simulator/mainline-b-rupture")
    assert result.status_code == 200, result.text
    incident_id = result.json()["incident_id"]
    assigned = client.post(
        f"/api/incidents/{incident_id}/assign-crew", json={"crew_id": "C1"}
    )
    assert assigned.status_code == 200, assigned.text
    client.post("/api/valves/V3/toggle", json={"incident_id": incident_id})
    return {"incident_id": incident_id}


@pytest.mark.parametrize("path", READ_ENDPOINTS)
def test_json_keys_are_snake_case_with_scenario_data(client, populated, path: str) -> None:
    response = client.get(path)
    assert response.status_code == 200
    body = response.json()
    assert body  # the scenario produced content for every endpoint
    _assert_snake_case(body, path)


def test_incident_detail_and_history_keys_are_snake_case(client, populated) -> None:
    incident_id = populated["incident_id"]
    for path in (
        f"/api/incidents/{incident_id}",
        f"/api/incidents/{incident_id}/history",
        "/api/simulator/status",
    ):
        response = client.get(path)
        assert response.status_code == 200, (path, response.text)
        _assert_snake_case(response.json(), path)

    response = client.post("/api/valves/V3/simulate-close")
    assert response.status_code == 200
    _assert_snake_case(response.json(), "simulate-close")


# --------------------------------------------------------------------------
# Timestamps (Requirement 14.4)
# --------------------------------------------------------------------------
def test_report_timestamps_are_iso_8601_utc(client) -> None:
    created = _create_report(client)
    _assert_utc_iso(created["created_at"])
    _assert_utc_iso(created["updated_at"])

    fetched = client.get(f"/api/reports/{created['id']}").json()
    _assert_utc_iso(fetched["created_at"])
    for item in client.get("/api/reports").json():
        _assert_utc_iso(item["created_at"])
        _assert_utc_iso(item["updated_at"])


def test_incident_and_history_timestamps_are_iso_8601_utc(client, populated) -> None:
    incident_id = populated["incident_id"]

    for item in client.get("/api/incidents").json():
        _assert_utc_iso(item["created_at"])
        _assert_utc_iso(item["updated_at"])

    detail = client.get(f"/api/incidents/{incident_id}").json()
    _assert_utc_iso(detail["created_at"])
    _assert_utc_iso(detail["updated_at"])
    assert detail["reports"]
    for report in detail["reports"]:
        _assert_utc_iso(report["created_at"])
    assert detail["history"]
    for entry in detail["history"]:
        _assert_utc_iso(entry["created_at"])

    history = client.get(f"/api/incidents/{incident_id}/history").json()
    assert history
    for entry in history:
        _assert_utc_iso(entry["created_at"])


# --------------------------------------------------------------------------
# Error bodies (Requirement 14.5)
# --------------------------------------------------------------------------
def test_404_responses_contain_detail(client) -> None:
    responses = [
        client.get("/api/reports/9999"),
        client.patch("/api/reports/9999", json={"status": "resolved"}),
        client.delete("/api/reports/9999"),
        client.get("/api/incidents/9999"),
        client.get("/api/incidents/9999/history"),
        client.get("/api/valves/V99"),
        client.post("/api/valves/V99/toggle"),
        client.post("/api/incidents/9999/assign-crew", json={"crew_id": "C1"}),
    ]
    for response in responses:
        assert response.status_code == 404, response.request.url
        assert "detail" in response.json()


def test_409_responses_contain_detail(client) -> None:
    report = _create_report(client)
    incident = _create_incident(client, [report["id"]])
    url = f"/api/incidents/{incident['id']}/assign-crew"
    assert client.post(url, json={"crew_id": "C1"}).status_code == 200
    crew_conflict = client.post(url, json={"crew_id": "C1"})
    assert crew_conflict.status_code == 409
    assert "detail" in crew_conflict.json()

    assert client.post("/api/simulator/mainline-b-rupture").status_code == 200
    simulator_conflict = client.post("/api/simulator/mainline-b-rupture")
    assert simulator_conflict.status_code == 409
    assert "detail" in simulator_conflict.json()


def test_422_responses_contain_detail(client) -> None:
    valid = {"building_id": "B1", "report_type": "leak", "description": "x"}
    responses = [
        client.post("/api/reports", json={**valid, "report_type": "flood"}),
        client.post("/api/reports", json={**valid, "building_id": "NOPE"}),
        client.post("/api/reports", json={"description": "missing fields"}),
        client.post("/api/incidents", json={"title": "t", "report_ids": [9999]}),
    ]
    for response in responses:
        assert response.status_code == 422, response.request.url
        assert "detail" in response.json()
