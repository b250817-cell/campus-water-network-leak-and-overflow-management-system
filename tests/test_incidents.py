"""Example tests for the ``/api/incidents`` and ``/api/crews`` endpoints."""

from __future__ import annotations

from typing import Any

import pytest

from services.live_manager import live


@pytest.fixture
def events(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict[str, Any] | None]]:
    """Record every broadcast Live_Event instead of sending it."""
    captured: list[tuple[str, dict[str, Any] | None]] = []

    async def fake_broadcast(event: str, data: dict[str, Any] | None = None) -> None:
        captured.append((event, data))

    monkeypatch.setattr(live, "broadcast", fake_broadcast)
    return captured


def _names(events: list[tuple[str, dict[str, Any] | None]]) -> list[str]:
    return [name for name, _ in events]


def _report(client, building_id: str = "B1", report_type: str = "leak") -> dict[str, Any]:
    response = client.post(
        "/api/reports",
        json={
            "building_id": building_id,
            "report_type": report_type,
            "description": "No water",
            "reporter_name": "Asha",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _wing_b_reports(client) -> list[dict[str, Any]]:
    return [_report(client, "B1"), _report(client, "B2", "low_pressure"), _report(client, "B3")]


def _create_incident(client, reports: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    reports = reports if reports is not None else _wing_b_reports(client)
    response = client.post(
        "/api/incidents",
        json={"title": "Wing B outage", "report_ids": [r["id"] for r in reports]},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _assign(client, incident_id: int, crew_id: str):
    return client.post(f"/api/incidents/{incident_id}/assign-crew", json={"crew_id": crew_id})


# --------------------------------------------------------------------------
# Create
# --------------------------------------------------------------------------
def test_create_returns_201_open_incident_with_merged_reports(client) -> None:
    reports = _wing_b_reports(client)
    response = client.post(
        "/api/incidents",
        json={"title": "Wing B outage", "report_ids": [r["id"] for r in reports]},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "open"
    assert body["title"] == "Wing B outage"
    assert body["crew_id"] is None
    assert body["created_at"].endswith("Z")
    assert sorted(r["id"] for r in body["reports"]) == sorted(r["id"] for r in reports)
    assert all(r["status"] == "merged" and r["incident_id"] == body["id"] for r in body["reports"])

    for report in reports:
        stored = client.get(f"/api/reports/{report['id']}").json()
        assert stored["status"] == "merged"
        assert stored["incident_id"] == body["id"]


def test_create_stores_root_cause_and_recommended_valve(client) -> None:
    body = _create_incident(client)
    assert body["root_cause_id"] == "P5"
    assert body["root_cause_type"] == "pipe"
    assert body["root_cause_label"] == "Branch B Leak"
    assert 0.0 <= body["root_cause_confidence"] <= 1.0
    assert body["recommended_valve_id"] == "V3"
    assert body["isolation"]["valve_id"] == "V3"
    assert {"WB", "B1", "B2", "B3"} <= set(body["isolation"]["starved_nodes"])
    assert {"WA", "A1", "A2"} <= set(body["isolation"]["unaffected_nodes"])


def test_create_records_created_history_entry(client) -> None:
    reports = _wing_b_reports(client)
    body = _create_incident(client, reports)
    assert [h["kind"] for h in body["history"]] == ["created"]
    details = body["history"][0]["details"]
    assert details["title"] == "Wing B outage"
    assert sorted(details["report_ids"]) == sorted(r["id"] for r in reports)


# --------------------------------------------------------------------------
# List, filter, detail
# --------------------------------------------------------------------------
def test_list_and_status_filter(client) -> None:
    assert client.get("/api/incidents").json() == []
    first = _create_incident(client)
    second = _create_incident(client, [_report(client, "A1")])
    client.patch(f"/api/incidents/{second['id']}", json={"status": "investigating"})

    listed = client.get("/api/incidents")
    assert listed.status_code == 200
    assert [i["id"] for i in listed.json()] == [first["id"], second["id"]]
    assert "reports" not in listed.json()[0]

    def ids(query: str) -> list[int]:
        response = client.get(f"/api/incidents?{query}")
        assert response.status_code == 200
        return [i["id"] for i in response.json()]

    assert ids("status=open") == [first["id"]]
    assert ids("status=investigating") == [second["id"]]
    assert ids("status=resolved") == []


def test_invalid_status_filter_returns_422(client) -> None:
    response = client.get("/api/incidents?status=bogus")
    assert response.status_code == 422
    assert "detail" in response.json()


def test_detail_contains_reports_root_cause_valve_crew_and_history(client) -> None:
    created = _create_incident(client)
    assert _assign(client, created["id"], "C1").status_code == 200

    response = client.get(f"/api/incidents/{created['id']}")
    assert response.status_code == 200
    body = response.json()
    assert len(body["reports"]) == 3
    assert body["root_cause_label"] == "Branch B Leak"
    assert body["root_cause_id"] == "P5"
    assert body["recommended_valve_id"] == "V3"
    assert body["crew"]["id"] == "C1"
    assert body["crew"]["availability"] == "assigned"
    assert body["crew"]["incident_id"] == created["id"]
    assert [h["kind"] for h in body["history"]] == ["created", "crew_assigned"]


# --------------------------------------------------------------------------
# Patch status and history
# --------------------------------------------------------------------------
def test_patch_status_updates_incident_and_records_history(client) -> None:
    created = _create_incident(client)
    response = client.patch(f"/api/incidents/{created['id']}", json={"status": "investigating"})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "investigating"
    assert body["history"][-1]["kind"] == "status_changed"
    assert body["history"][-1]["details"] == {
        "previous_status": "open",
        "new_status": "investigating",
    }
    assert client.get(f"/api/incidents/{created['id']}").json()["status"] == "investigating"


def test_history_is_ascending_with_created_first(client) -> None:
    created = _create_incident(client)
    client.patch(f"/api/incidents/{created['id']}", json={"status": "investigating"})
    _assign(client, created["id"], "C2")
    client.patch(f"/api/incidents/{created['id']}", json={"status": "isolated"})

    response = client.get(f"/api/incidents/{created['id']}/history")
    assert response.status_code == 200
    entries = response.json()
    assert [e["kind"] for e in entries] == [
        "created",
        "status_changed",
        "crew_assigned",
        "status_changed",
    ]
    stamps = [e["created_at"] for e in entries]
    assert stamps == sorted(stamps)
    assert all(stamp.endswith("Z") for stamp in stamps)
    assert all(e["incident_id"] == created["id"] for e in entries)
    assert entries[2]["details"] == {"crew_id": "C2"}


# --------------------------------------------------------------------------
# Crews
# --------------------------------------------------------------------------
def test_list_crews_returns_seeded_crews(client) -> None:
    response = client.get("/api/crews")
    assert response.status_code == 200
    crews = response.json()
    assert [c["id"] for c in crews] == ["C1", "C2", "C3"]
    assert all(c["availability"] == "available" and c["incident_id"] is None for c in crews)


def test_crew_availability_filter(client) -> None:
    created = _create_incident(client)
    _assign(client, created["id"], "C2")

    assigned = client.get("/api/crews?availability=assigned")
    assert assigned.status_code == 200
    assert [(c["id"], c["incident_id"]) for c in assigned.json()] == [("C2", created["id"])]

    available = client.get("/api/crews?availability=available")
    assert [c["id"] for c in available.json()] == ["C1", "C3"]

    bad = client.get("/api/crews?availability=bogus")
    assert bad.status_code == 422
    assert "detail" in bad.json()


def test_assign_crew_success(client) -> None:
    created = _create_incident(client)
    response = _assign(client, created["id"], "C1")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "crew_assigned"
    assert body["crew_id"] == "C1"
    assert body["crew"]["id"] == "C1"
    assert body["history"][-1]["kind"] == "crew_assigned"
    assert body["history"][-1]["details"] == {"crew_id": "C1"}

    crews = {c["id"]: c for c in client.get("/api/crews").json()}
    assert crews["C1"]["availability"] == "assigned"
    assert crews["C1"]["incident_id"] == created["id"]
    assert crews["C2"]["availability"] == "available"


def test_assign_already_assigned_crew_returns_409_and_changes_nothing(client) -> None:
    first = _create_incident(client)
    second = _create_incident(client, [_report(client, "A1")])
    assert _assign(client, first["id"], "C1").status_code == 200

    response = _assign(client, second["id"], "C1")
    assert response.status_code == 409
    assert "detail" in response.json()

    after = client.get(f"/api/incidents/{second['id']}").json()
    assert after["status"] == "open"
    assert after["crew_id"] is None
    assert [h["kind"] for h in after["history"]] == ["created"]
    crew = next(c for c in client.get("/api/crews").json() if c["id"] == "C1")
    assert crew["incident_id"] == first["id"]


def test_assign_unknown_crew_or_incident_returns_404(client) -> None:
    created = _create_incident(client)

    unknown_crew = _assign(client, created["id"], "C99")
    assert unknown_crew.status_code == 404
    assert "detail" in unknown_crew.json()
    after = client.get(f"/api/incidents/{created['id']}").json()
    assert after["status"] == "open"
    assert after["crew_id"] is None

    unknown_incident = _assign(client, 9999, "C1")
    assert unknown_incident.status_code == 404
    assert "detail" in unknown_incident.json()
    crew = next(c for c in client.get("/api/crews").json() if c["id"] == "C1")
    assert crew["availability"] == "available"


# --------------------------------------------------------------------------
# Resolve cascade
# --------------------------------------------------------------------------
def test_resolving_cascades_to_reports_and_crew(client) -> None:
    reports = _wing_b_reports(client)
    created = _create_incident(client, reports)
    _assign(client, created["id"], "C3")

    response = client.patch(f"/api/incidents/{created['id']}", json={"status": "resolved"})
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "resolved"
    assert all(r["status"] == "resolved" for r in body["reports"])
    assert body["history"][-1]["kind"] == "status_changed"
    assert body["history"][-1]["details"]["new_status"] == "resolved"

    for report in reports:
        assert client.get(f"/api/reports/{report['id']}").json()["status"] == "resolved"
    crew = next(c for c in client.get("/api/crews").json() if c["id"] == "C3")
    assert crew["availability"] == "available"
    assert crew["incident_id"] is None
    assert [c["id"] for c in client.get("/api/crews?availability=available").json()] == [
        "C1",
        "C2",
        "C3",
    ]


# --------------------------------------------------------------------------
# Errors
# --------------------------------------------------------------------------
def test_unknown_report_id_returns_422_and_creates_no_incident(client) -> None:
    report = _report(client)
    response = client.post(
        "/api/incidents", json={"title": "Bad", "report_ids": [report["id"], 9999]}
    )
    assert response.status_code == 422
    body = response.json()
    assert "detail" in body
    assert any("report_ids" in error["loc"] for error in body["detail"])
    assert client.get("/api/incidents").json() == []
    stored = client.get(f"/api/reports/{report['id']}").json()
    assert stored["status"] == "open"
    assert stored["incident_id"] is None


def test_invalid_create_bodies_return_422(client) -> None:
    for body in (
        {"title": "No reports", "report_ids": []},
        {"title": "", "report_ids": [1]},
        {"report_ids": [1]},
    ):
        response = client.post("/api/incidents", json=body)
        assert response.status_code == 422
        assert "detail" in response.json()
    assert client.get("/api/incidents").json() == []


def test_invalid_status_on_patch_returns_422_and_changes_nothing(client) -> None:
    created = _create_incident(client)
    response = client.patch(f"/api/incidents/{created['id']}", json={"status": "bogus"})
    assert response.status_code == 422
    assert "detail" in response.json()
    after = client.get(f"/api/incidents/{created['id']}").json()
    assert after["status"] == "open"
    assert [h["kind"] for h in after["history"]] == ["created"]


def test_unknown_incident_returns_404_with_detail(client) -> None:
    responses = [
        client.get("/api/incidents/9999"),
        client.patch("/api/incidents/9999", json={"status": "resolved"}),
        client.get("/api/incidents/9999/history"),
    ]
    for response in responses:
        assert response.status_code == 404
        assert "detail" in response.json()


# --------------------------------------------------------------------------
# Live events
# --------------------------------------------------------------------------
def test_create_broadcasts_incident_created(client, events) -> None:
    reports = _wing_b_reports(client)
    events.clear()
    created = _create_incident(client, reports)

    names = _names(events)
    assert names.count("incident.created") == 1
    data = dict(events)["incident.created"]
    assert data["id"] == created["id"]
    assert data["status"] == "open"
    assert data["root_cause_label"] == "Branch B Leak"
    assert data["recommended_valve_id"] == "V3"
    assert "incident.updated" not in names


def test_patch_broadcasts_incident_updated(client, events) -> None:
    created = _create_incident(client)
    events.clear()
    client.patch(f"/api/incidents/{created['id']}", json={"status": "investigating"})

    assert _names(events) == ["incident.updated"]
    data = events[0][1]
    assert data["id"] == created["id"]
    assert data["status"] == "investigating"


def test_assign_broadcasts_incident_updated_and_crew_updated(client, events) -> None:
    created = _create_incident(client)
    events.clear()
    _assign(client, created["id"], "C1")

    assert _names(events) == ["incident.updated", "crew.updated"]
    incident_data, crew_data = events[0][1], events[1][1]
    assert incident_data["status"] == "crew_assigned"
    assert incident_data["crew_id"] == "C1"
    assert crew_data["id"] == "C1"
    assert crew_data["availability"] == "assigned"
    assert crew_data["incident_id"] == created["id"]


def test_resolve_broadcasts_crew_updated_with_available_crew(client, events) -> None:
    created = _create_incident(client)
    _assign(client, created["id"], "C1")
    events.clear()
    client.patch(f"/api/incidents/{created['id']}", json={"status": "resolved"})

    names = _names(events)
    assert names[:2] == ["incident.updated", "crew.updated"]
    assert events[0][1]["status"] == "resolved"
    assert events[1][1]["id"] == "C1"
    assert events[1][1]["availability"] == "available"


def test_failed_requests_broadcast_nothing(client, events) -> None:
    created = _create_incident(client)
    _assign(client, created["id"], "C1")
    other = _create_incident(client, [_report(client, "A1")])
    events.clear()

    client.post("/api/incidents", json={"title": "Bad", "report_ids": [9999]})
    client.patch(f"/api/incidents/{created['id']}", json={"status": "bogus"})
    client.patch("/api/incidents/9999", json={"status": "resolved"})
    _assign(client, other["id"], "C1")
    _assign(client, other["id"], "C99")
    _assign(client, 9999, "C2")
    assert events == []
