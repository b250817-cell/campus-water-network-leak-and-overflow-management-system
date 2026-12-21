"""Shared pytest fixtures: temporary database and TestClient."""

from __future__ import annotations

from pathlib import Path
from typing import Iterator

import pytest
from fastapi.testclient import TestClient

import database


@pytest.fixture(autouse=True)
def _no_sim_delay(monkeypatch: pytest.MonkeyPatch) -> None:
    """Remove the pause between simulated reports in every test."""
    monkeypatch.setenv("HYDROTRACE_SIM_STEP_DELAY_MS", "0")


@pytest.fixture
def db_path(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    """Point the database module at a fresh SQLite file and create the tables."""
    path = str(tmp_path / "hydrotrace_test.db")
    monkeypatch.setenv("HYDROTRACE_DB_PATH", path)
    original_engine = database.engine
    database.configure_database(path)
    database.init_db()
    try:
        yield path
    finally:
        database.engine.dispose()
        database.engine = original_engine
        database.SessionLocal.configure(bind=original_engine)


@pytest.fixture
def db_session(db_path: str) -> Iterator["database.Session"]:
    """A session on the temporary database."""
    with database.SessionLocal() as session:
        yield session


@pytest.fixture
def client(db_path: str) -> Iterator[TestClient]:
    """TestClient whose lifespan runs against the temporary database."""
    from main import create_app

    with TestClient(create_app(), raise_server_exceptions=False) as test_client:
        yield test_client
