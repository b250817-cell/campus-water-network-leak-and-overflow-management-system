"""Persistence and write-failure tests (task 13.2).

Persistence: data written through the API must survive recreating the engine on
the same SQLite file, and the seed must not be applied a second time.

Failure: a database write error must produce HTTP 500 with a JSON ``detail``,
leave nothing stored, and broadcast no Live_Event.

Requirements: 1.1, 1.2, 2.4, 2.5.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

import database
from models import (
    Building,
    Crew,
    Incident,
    IncidentHistory,
    Junction,
    Pipe,
    Report,
    Tank,
    Valve,
)
from services.live_manager import live

COUNTED_MODELS = (
    Tank,
    Junction,
    Building,
    Valve,
    Pipe,
    Crew,
    Report,
    Incident,
    IncidentHistory,
)


@pytest.fixture
def file_db(tmp_path) -> Iterator[str]:
    """A path for a SQLite file. The module-level engine is restored afterwards."""
    original_engine = database.engine
    try:
        yield str(tmp_path / "persistence_test.db")
    finally:
        database.engine.dispose()
        database.engine = original_engine
        database.SessionLocal.configure(bind=original_engine)


@contextmanager
def running_app(path: str) -> Iterator[TestClient]:
    """Point the engine at ``path`` and run the app (lifespan included) on it."""
    from main import create_app

    database.configure_database(path)
    with TestClient(create_app(), raise_server_exceptions=False) as test_client:
        yield test_client


def _row_counts() -> dict[str, int]:
    with database.SessionLocal() as session:
        return {
            model.__name__: session.execute(
                select(func.count()).select_from(model)
            ).scalar_one()
            for model in COUNTED_MODELS
        }


def _snapshot(client: TestClient) -> dict:
    """JSON of every endpoint that exposes persisted state."""
    snapshot: dict = {}
    for name, url in (
        ("reports", "/api/reports"),
        ("incidents", "/api/incidents"),
        ("valves", "/api/valves"),
        ("crews", "/api/crews"),
        ("simulator", "/api/simulator/status"),
        ("topology", "/api/topology"),
    ):
        response = client.get(url)
        assert response.status_code == 200, f"{url}: {response.text}"
        snapshot[name] = response.json()
    for incident in snapshot["incidents"]:
        response = client.get(f"/api/incidents/{incident['id']}")
        assert response.status_code == 200
        snapshot[f"incident_{incident['id']}"] = response.json()
    return snapshot


# --------------------------------------------------------------------------
# Persistence (Requirements 1.1, 1.2, 2.4)
# --------------------------------------------------------------------------
def test_data_survives_recreating_the_engine_on_the_same_file(file_db):
    with running_app(file_db) as client:
        seeded_counts = _row_counts()

        # Two manual reports merged into a manual incident.
        report_ids = []
        for building_id, report_type in (("B1", "low_pressure"), ("B2", "leak")):
            response = client.post(
                "/api/reports",
                json={
                    "building_id": building_id,
                    "report_type": report_type,
                    "description": f"Persistence check in {building_id}",
                    "reporter_name": "Tester",
                },
            )
            assert response.status_code == 201, response.text
            report_ids.append(response.json()["id"])

        response = client.post(
            "/api/incidents",
            json={"title": "Persistence incident", "report_ids": report_ids},
        )
        assert response.status_code == 201, response.text
        incident_id = response.json()["id"]

        # Toggle a valve and assign a crew.
        response = client.post("/api/valves/V2/toggle")
        assert response.status_code == 200, response.text
        assert response.json()["state"] == "closed"

        response = client.post(
            f"/api/incidents/{incident_id}/assign-crew", json={"crew_id": "C1"}
        )
        assert response.status_code == 200, response.text
        assert response.json()["crew_id"] == "C1"

        # Change the simulation state (also adds 9 reports and a second incident).
        response = client.post("/api/simulator/mainline-b-rupture")
        assert response.status_code == 200, response.text
        simulator_incident_id = response.json()["incident_id"]

        before = _snapshot(client)
        counts_before = _row_counts()

    # Sanity checks on what was written before the restart.
    assert len(before["reports"]) == 2 + 9
    assert len(before["incidents"]) == 2
    assert {v["id"]: v["state"] for v in before["valves"]}["V2"] == "closed"
    assert {c["id"]: c["availability"] for c in before["crews"]}["C1"] == "assigned"
    assert before["simulator"] == {
        "state": "completed",
        "incident_id": simulator_incident_id,
    }
    assert counts_before["Report"] == 11
    assert counts_before["Incident"] == 2
    for name in ("Tank", "Junction", "Building", "Valve", "Pipe", "Crew"):
        assert counts_before[name] == seeded_counts[name]

    # Recreate the engine on the same file and start the app again.
    with running_app(file_db) as client:
        after = _snapshot(client)
        counts_after = _row_counts()

    assert after == before
    assert counts_after == counts_before  # the seed was not applied again


# --------------------------------------------------------------------------
# Write failure (Requirements 2.4, 2.5)
# --------------------------------------------------------------------------
REPORT_BODY = {
    "building_id": "B1",
    "report_type": "leak",
    "description": "Water on the floor",
    "reporter_name": "Tester",
}


def _raise_operational_error(self: Session, *args, **kwargs) -> None:
    raise OperationalError("INSERT INTO reports", {}, Exception("disk I/O error"))


def test_failed_write_returns_500_stores_nothing_and_broadcasts_nothing(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    # One report stored before the failure must stay untouched.
    first = client.post("/api/reports", json={**REPORT_BODY, "description": "First"})
    assert first.status_code == 201
    stored_before = client.get("/api/reports").json()
    assert len(stored_before) == 1

    broadcast = AsyncMock()
    with monkeypatch.context() as patch:
        patch.setattr(live, "broadcast", broadcast)
        patch.setattr(Session, "commit", _raise_operational_error)

        response = client.post("/api/reports", json=REPORT_BODY)

    assert response.status_code == 500
    assert response.headers["content-type"].startswith("application/json")
    assert response.json() == {"detail": "Database error"}
    broadcast.assert_not_called()

    # Nothing from the failed request was stored.
    assert client.get("/api/reports").json() == stored_before
    assert _row_counts()["Report"] == 1


def test_report_creation_works_again_after_a_failed_write(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    with monkeypatch.context() as patch:
        patch.setattr(Session, "commit", _raise_operational_error)
        assert client.post("/api/reports", json=REPORT_BODY).status_code == 500
    assert client.get("/api/reports").json() == []

    broadcast = AsyncMock()
    monkeypatch.setattr(live, "broadcast", broadcast)
    response = client.post("/api/reports", json=REPORT_BODY)

    assert response.status_code == 201
    assert [r["id"] for r in client.get("/api/reports").json()] == [response.json()["id"]]
    assert broadcast.await_count == 1
    assert broadcast.await_args.args[0] == "report.created"
