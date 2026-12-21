"""Example tests for the ``/api/reports`` endpoints and their Live_Events."""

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


def _payload(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "building_id": "B1",
        "report_type": "leak",
        "description": "Water pooling near the entrance",
        "reporter_name": "Asha",
    }
    body.update(overrides)
    return body


def _create(client, **overrides: Any) -> dict[str, Any]:
    response = client.post("/api/reports", json=_payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


# --------------------------------------------------------------------------
# Create, list, get
# --------------------------------------------------------------------------
def test_create_returns_201_open_report_with_fields_echoed(client) -> None:
    response = client.post("/api/reports", json=_payload())
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "open"
    assert body["building_id"] == "B1"
    assert body["report_type"] == "leak"
    assert body["description"] == "Water pooling near the entrance"
    assert body["reporter_name"] == "Asha"
    assert body["incident_id"] is None
    assert isinstance(body["id"], int)
    assert body["created_at"].endswith("Z")


def test_list_returns_all_reports(client) -> None:
    assert client.get("/api/reports").json() == []
    first = _create(client)
    second = _create(client, building_id="A1", report_type="overflow")
    response = client.get("/api/reports")
    assert response.status_code == 200
    assert [r["id"] for r in response.json()] == [first["id"], second["id"]]


def test_get_returns_the_report(client) -> None:
    created = _create(client)
    response = client.get(f"/api/reports/{created['id']}")
    assert response.status_code == 200
    assert response.json() == created


# --------------------------------------------------------------------------
# Filters
# --------------------------------------------------------------------------
def test_filters_by_status_type_building_and_combined(client) -> None:
    r1 = _create(client, building_id="B1", report_type="leak")
    r2 = _create(client, building_id="B1", report_type="low_pressure")
    r3 = _create(client, building_id="A1", report_type="leak")
    client.patch(f"/api/reports/{r3['id']}", json={"status": "resolved"})

    def ids(query: str) -> list[int]:
        response = client.get(f"/api/reports?{query}")
        assert response.status_code == 200
        return [r["id"] for r in response.json()]

    assert ids("status=open") == [r1["id"], r2["id"]]
    assert ids("status=resolved") == [r3["id"]]
    assert ids("type=leak") == [r1["id"], r3["id"]]
    assert ids("type=low_pressure") == [r2["id"]]
    assert ids("building_id=B1") == [r1["id"], r2["id"]]
    assert ids("building_id=A1") == [r3["id"]]
    assert ids("status=open&type=leak&building_id=B1") == [r1["id"]]
    assert ids("status=resolved&building_id=B1") == []


# --------------------------------------------------------------------------
# Patch and delete
# --------------------------------------------------------------------------
def test_patch_updates_status_and_persists_it(client) -> None:
    created = _create(client)
    response = client.patch(f"/api/reports/{created['id']}", json={"status": "dismissed"})
    assert response.status_code == 200
    assert response.json()["status"] == "dismissed"
    assert response.json()["id"] == created["id"]
    assert client.get(f"/api/reports/{created['id']}").json()["status"] == "dismissed"


def test_delete_returns_204_then_404(client) -> None:
    created = _create(client)
    response = client.delete(f"/api/reports/{created['id']}")
    assert response.status_code == 204
    assert response.content == b""
    assert client.get(f"/api/reports/{created['id']}").status_code == 404
    assert client.get("/api/reports").json() == []


# --------------------------------------------------------------------------
# Errors
# --------------------------------------------------------------------------
def test_unknown_building_returns_422_naming_building_id(client) -> None:
    response = client.post("/api/reports", json=_payload(building_id="NOPE"))
    assert response.status_code == 422
    body = response.json()
    assert "detail" in body
    assert any("building_id" in error["loc"] for error in body["detail"])
    assert client.get("/api/reports").json() == []


def test_invalid_type_returns_422_naming_report_type(client) -> None:
    response = client.post("/api/reports", json=_payload(report_type="flood"))
    assert response.status_code == 422
    body = response.json()
    assert "detail" in body
    assert any("report_type" in error["loc"] for error in body["detail"])
    assert client.get("/api/reports").json() == []


def test_invalid_status_on_patch_returns_422(client) -> None:
    created = _create(client)
    response = client.patch(f"/api/reports/{created['id']}", json={"status": "bogus"})
    assert response.status_code == 422
    assert "detail" in response.json()
    assert client.get(f"/api/reports/{created['id']}").json()["status"] == "open"


def test_unknown_report_id_returns_404_with_detail(client) -> None:
    responses = [
        client.get("/api/reports/9999"),
        client.patch("/api/reports/9999", json={"status": "resolved"}),
        client.delete("/api/reports/9999"),
    ]
    for response in responses:
        assert response.status_code == 404
        assert "detail" in response.json()


# --------------------------------------------------------------------------
# Live events
# --------------------------------------------------------------------------
def test_create_broadcasts_report_created(client, events) -> None:
    created = _create(client)
    assert events == [("report.created", created)]


def test_patch_broadcasts_report_updated(client, events) -> None:
    created = _create(client)
    events.clear()
    updated = client.patch(
        f"/api/reports/{created['id']}", json={"status": "resolved"}
    ).json()
    assert events == [("report.updated", updated)]
    assert events[0][1]["status"] == "resolved"


def test_delete_broadcasts_report_deleted(client, events) -> None:
    created = _create(client)
    events.clear()
    client.delete(f"/api/reports/{created['id']}")
    assert events == [("report.deleted", {"id": created["id"]})]


def test_failed_requests_broadcast_nothing(client, events) -> None:
    client.post("/api/reports", json=_payload(building_id="NOPE"))
    client.post("/api/reports", json=_payload(report_type="flood"))
    client.patch("/api/reports/9999", json={"status": "resolved"})
    client.delete("/api/reports/9999")
    assert events == []
