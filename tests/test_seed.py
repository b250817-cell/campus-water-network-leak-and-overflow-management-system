"""Example tests for seeding the sample campus network (task 2.4).

These tests are self-contained: each one points the module-level database at a
temporary SQLite file and starts it with ``init_db``.
"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

import database
from data import seed_data
from models import (
    Building,
    Crew,
    Junction,
    Pipe,
    SimulationState,
    Tank,
    Valve,
)

EXPECTED_NODES = {
    # id: (table model, label, x, y)
    "T1": (Tank, "Tank T1", 400, 0),
    "V1": (Valve, "Valve V1 (Mainline)", 400, 100),
    "J1": (Junction, "Mainline Junction", 400, 200),
    "V2": (Valve, "Valve V2 (Branch A)", 200, 300),
    "V3": (Valve, "Valve V3 (Branch B)", 600, 300),
    "WA": (Building, "Wing A", 200, 400),
    "WB": (Building, "Wing B", 600, 400),
    "A1": (Building, "Block A1", 100, 520),
    "A2": (Building, "CS Lab A2", 300, 520),
    "B1": (Building, "Block B1", 480, 520),
    "B2": (Building, "Block B2", 600, 520),
    "B3": (Building, "Hostel B3", 720, 520),
}

EXPECTED_PIPES = {
    "P1": ("T1", "V1"),
    "P2": ("V1", "J1"),
    "P3": ("J1", "V2"),
    "P4": ("J1", "V3"),
    "P5": ("V3", "WB"),
    "P6": ("V2", "WA"),
    "P7": ("WA", "A1"),
    "P8": ("WA", "A2"),
    "P9": ("WB", "B1"),
    "P10": ("WB", "B2"),
    "P11": ("WB", "B3"),
}

EXPECTED_BUILDING_KINDS = {
    "WA": ("wing", False),
    "WB": ("wing", False),
    "A1": ("block", True),
    "A2": ("lab", True),
    "B1": ("block", True),
    "B2": ("block", True),
    "B3": ("hostel", False),
}


@pytest.fixture
def seeded_db(tmp_path):
    """Point the module-level database at a fresh temp file and run init_db."""
    original_engine = database.engine
    database.configure_database(str(tmp_path / "seed_test.db"))
    try:
        database.init_db()
        yield database.SessionLocal
    finally:
        database.engine.dispose()
        database.engine = original_engine
        database.SessionLocal.configure(bind=original_engine)


def _count(session, model) -> int:
    return session.execute(select(func.count()).select_from(model)).scalar_one()


def test_tables_are_created_and_simulation_state_is_idle(seeded_db):
    with seeded_db() as session:
        state = session.get(SimulationState, 1)
        assert state is not None
        assert state.state == "idle"
        assert state.incident_id is None


def test_seed_contains_exact_nodes_with_positions_and_labels(seeded_db):
    with seeded_db() as session:
        assert _count(session, Tank) == 1
        assert _count(session, Junction) == 1
        assert _count(session, Building) == 7
        assert _count(session, Valve) == 3

        found: dict[str, tuple] = {}
        for model in (Tank, Junction, Building, Valve):
            for row in session.execute(select(model)).scalars():
                assert row.id not in found, f"duplicate node id {row.id}"
                found[row.id] = (model, row.label, row.pos_x, row.pos_y)

    assert found == EXPECTED_NODES


def test_every_node_has_a_position(seeded_db):
    with seeded_db() as session:
        for model in (Tank, Junction, Building, Valve):
            for row in session.execute(select(model)).scalars():
                assert row.pos_x is not None and row.pos_y is not None


def test_building_kinds_and_academic_flags(seeded_db):
    with seeded_db() as session:
        found = {
            b.id: (b.kind, b.is_academic)
            for b in session.execute(select(Building)).scalars()
        }
    assert found == EXPECTED_BUILDING_KINDS


def test_seed_contains_exact_pipes(seeded_db):
    with seeded_db() as session:
        found = {
            p.id: (p.source_id, p.target_id)
            for p in session.execute(select(Pipe)).scalars()
        }
    assert found == EXPECTED_PIPES


def test_pipe_endpoints_reference_existing_nodes(seeded_db):
    with seeded_db() as session:
        node_ids = set()
        for model in (Tank, Junction, Building, Valve):
            node_ids.update(session.execute(select(model.id)).scalars())
        pipes = session.execute(select(Pipe)).scalars().all()
    for pipe in pipes:
        assert pipe.source_id in node_ids
        assert pipe.target_id in node_ids


def test_all_valves_start_open(seeded_db):
    with seeded_db() as session:
        states = {v.id: v.state for v in session.execute(select(Valve)).scalars()}
    assert states == {"V1": "open", "V2": "open", "V3": "open"}


def test_three_crews_are_available(seeded_db):
    with seeded_db() as session:
        crews = {
            c.id: (c.name, c.availability)
            for c in session.execute(select(Crew)).scalars()
        }
    assert crews == {
        "C1": ("Alpha Team", "available"),
        "C2": ("Bravo Team", "available"),
        "C3": ("Charlie Team", "available"),
    }


def test_second_startup_does_not_overwrite_modified_data(seeded_db):
    with seeded_db() as session:
        session.get(Valve, "V3").state = "closed"
        session.get(Crew, "C1").availability = "assigned"
        session.get(Tank, "T1").label = "Renamed Tank"
        session.get(Building, "B1").pos_x = 999
        session.commit()

    database.init_db()

    with seeded_db() as session:
        assert session.get(Valve, "V3").state == "closed"
        assert session.get(Crew, "C1").availability == "assigned"
        assert session.get(Tank, "T1").label == "Renamed Tank"
        assert session.get(Building, "B1").pos_x == 999


def test_second_startup_does_not_duplicate_or_restore_deleted_rows(seeded_db):
    with seeded_db() as session:
        session.delete(session.get(Pipe, "P11"))
        session.commit()

    database.init_db()

    with seeded_db() as session:
        assert session.get(Pipe, "P11") is None
        assert _count(session, Pipe) == 10
        assert _count(session, Tank) == 1
        assert _count(session, Building) == 7
        assert _count(session, Valve) == 3
        assert _count(session, Crew) == 3


def test_seed_if_empty_reports_whether_it_inserted(seeded_db):
    with seeded_db() as session:
        assert seed_data.seed_if_empty(session) is False


def test_seed_if_empty_inserts_into_empty_tables(tmp_path):
    original_engine = database.engine
    database.configure_database(str(tmp_path / "empty.db"))
    try:
        import models  # noqa: F401

        database.Base.metadata.create_all(bind=database.engine)
        with database.SessionLocal() as session:
            assert seed_data.seed_if_empty(session) is True
            assert _count(session, Pipe) == 11
            assert _count(session, Crew) == 3
    finally:
        database.engine.dispose()
        database.engine = original_engine
        database.SessionLocal.configure(bind=original_engine)
