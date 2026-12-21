"""Example tests for the graph engine adapter (task 3.5).

Covers mock mode with a missing engine, forced mock mode, delegation to an
injected fake engine, the V3 isolation result on the seeded network, and a
static check that only the adapter imports the graph engine.
"""

from __future__ import annotations

import ast
import logging
import sys
import types
from pathlib import Path

import pytest
from sqlalchemy import select

from models import Building, Junction, Pipe, Tank, Valve
from services import graph_adapter

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ADAPTER_PATH = PROJECT_ROOT / "services" / "graph_adapter.py"
SKIPPED_DIRS = {".venv", "venv", ".git", ".kiro", "__pycache__", "node_modules"}

MISSING_MODULE = "hydrotrace_definitely_missing_engine"
FAKE_MODULE = "hydrotrace_fake_engine_for_tests"


# --------------------------------------------------------------------------
# Fixtures and helpers
# --------------------------------------------------------------------------
@pytest.fixture(autouse=True)
def _restore_adapter_state():
    """Restore the adapter's engine after every test."""
    saved = graph_adapter._engine
    try:
        yield
    finally:
        graph_adapter._engine = saved


@pytest.fixture
def graph(db_session) -> dict:
    """Graph dictionary built from the seeded database."""
    nodes: list[dict] = []
    for tank in db_session.scalars(select(Tank)):
        nodes.append({"id": tank.id, "type": "tank", "label": tank.label})
    for junction in db_session.scalars(select(Junction)):
        nodes.append({"id": junction.id, "type": "junction", "label": junction.label})
    for valve in db_session.scalars(select(Valve)):
        nodes.append(
            {"id": valve.id, "type": "valve", "label": valve.label, "state": valve.state}
        )
    for building in db_session.scalars(select(Building)):
        nodes.append(
            {
                "id": building.id,
                "type": "wing" if building.kind == "wing" else "building",
                "label": building.label,
                "is_academic": bool(building.is_academic),
            }
        )
    edges = [
        {"id": p.id, "source": p.source_id, "target": p.target_id}
        for p in db_session.scalars(select(Pipe))
    ]
    return {"nodes": nodes, "edges": edges}


def _reports(*building_ids: str) -> list[dict]:
    return [
        {
            "id": i + 1,
            "building_id": b,
            "report_type": "low_pressure",
            "created_at": "2024-01-01T00:00:00Z",
        }
        for i, b in enumerate(building_ids)
    ]


class FakeEngine:
    """Engine stand-in that records calls and returns fixed, valid results."""

    def __init__(self) -> None:
        self.root_cause_calls: list[tuple] = []
        self.simulate_calls: list[tuple] = []

    def find_root_cause(self, graph, reports):
        self.root_cause_calls.append((graph, reports))
        return {
            "root_cause_id": "P4",
            "root_cause_type": "pipe",
            "label": "Fake Engine Leak",
            "confidence": 0.42,
        }

    def simulate_valve(self, graph, valve_id):
        self.simulate_calls.append((graph, valve_id))
        return {
            "valve_id": valve_id,
            "starved_nodes": ["FAKE"],
            "unaffected_nodes": ["OTHER"],
            "impact_count": 99,
        }


# --------------------------------------------------------------------------
# Mode selection (Requirements 10.3, 10.4, 10.5)
# --------------------------------------------------------------------------
def test_missing_engine_selects_mock_mode_and_warns(monkeypatch, caplog):
    monkeypatch.setenv("HYDROTRACE_GRAPH_ENGINE_MODULE", MISSING_MODULE)
    monkeypatch.delenv("HYDROTRACE_FORCE_MOCK", raising=False)
    graph_adapter.set_engine(types.SimpleNamespace(
        find_root_cause=lambda g, r: {}, simulate_valve=lambda g, v: {}
    ))
    assert graph_adapter.engine_mode() == "real"

    with caplog.at_level(logging.WARNING, logger=graph_adapter.logger.name):
        mode = graph_adapter.load_engine()

    assert mode == "mock"
    assert graph_adapter.engine_mode() == "mock"
    assert any(
        r.levelno == logging.WARNING and "mock mode" in r.getMessage()
        for r in caplog.records
    )


def test_forced_mock_ignores_available_engine(monkeypatch):
    fake = FakeEngine()
    module = types.ModuleType(FAKE_MODULE)
    module.find_root_cause = fake.find_root_cause
    module.simulate_valve = fake.simulate_valve
    monkeypatch.setitem(sys.modules, FAKE_MODULE, module)
    monkeypatch.setenv("HYDROTRACE_GRAPH_ENGINE_MODULE", FAKE_MODULE)

    monkeypatch.setenv("HYDROTRACE_FORCE_MOCK", "false")
    assert graph_adapter.load_engine() == "real"

    monkeypatch.setenv("HYDROTRACE_FORCE_MOCK", "true")
    assert graph_adapter.load_engine() == "mock"
    assert graph_adapter.engine_mode() == "mock"


def test_engine_module_missing_a_function_selects_mock_mode():
    partial = types.SimpleNamespace(find_root_cause=lambda g, r: {})
    assert graph_adapter.set_engine(partial) == "mock"


def test_set_engine_none_selects_mock_mode():
    assert graph_adapter.set_engine(FakeEngine()) == "real"
    assert graph_adapter.set_engine(None) == "mock"


# --------------------------------------------------------------------------
# Delegation to an injected engine (Requirement 10.3)
# --------------------------------------------------------------------------
def test_delegates_to_injected_fake_engine(graph):
    fake = FakeEngine()
    assert graph_adapter.set_engine(fake) == "real"

    reports = _reports("B1", "B2")
    root = graph_adapter.find_root_cause(graph, reports)
    isolation = graph_adapter.simulate_valve(graph, "V3")

    assert root == {
        "root_cause_id": "P4",
        "root_cause_type": "pipe",
        "label": "Fake Engine Leak",
        "confidence": 0.42,
    }
    assert isolation == {
        "valve_id": "V3",
        "starved_nodes": ["FAKE"],
        "unaffected_nodes": ["OTHER"],
        "impact_count": 99,
    }
    assert len(fake.root_cause_calls) == 1
    assert fake.root_cause_calls[0][0] == graph
    assert fake.root_cause_calls[0][1] == reports
    assert fake.simulate_calls[0][1] == "V3"
    assert fake.simulate_calls[0][0] == graph


# --------------------------------------------------------------------------
# Mock results on the seeded network (Requirements 10.6, 10.7)
# --------------------------------------------------------------------------
def test_mock_root_cause_for_wing_b_reports(graph):
    graph_adapter.set_engine(None)
    result = graph_adapter.find_root_cause(graph, _reports("B1", "B2", "B3"))
    assert result["root_cause_id"] == "P5"
    assert result["root_cause_type"] == "pipe"
    assert result["label"] == "Branch B Leak"


def test_closing_v3_starves_wing_b_and_spares_wing_a(graph):
    graph_adapter.set_engine(None)
    result = graph_adapter.simulate_valve(graph, "V3")

    assert result["valve_id"] == "V3"
    assert set(result["starved_nodes"]) == {"WB", "B1", "B2", "B3"}
    assert {"WA", "A1", "A2"} <= set(result["unaffected_nodes"])
    assert not {"WA", "A1", "A2"} & set(result["starved_nodes"])
    assert result["impact_count"] == 4


def test_simulate_valve_does_not_modify_the_graph(graph):
    graph_adapter.set_engine(None)
    before = repr(graph)
    graph_adapter.simulate_valve(graph, "V3")
    assert repr(graph) == before


# --------------------------------------------------------------------------
# Only the adapter touches the engine (Requirement 10.2)
# --------------------------------------------------------------------------
def _project_python_files() -> list[Path]:
    return [
        path
        for path in PROJECT_ROOT.rglob("*.py")
        if not SKIPPED_DIRS & set(path.relative_to(PROJECT_ROOT).parts)
    ]


def _imported_modules(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    modules: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            modules.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            modules.add(base)
            # "from services import mock_engine" imports services.mock_engine
            modules.update(f"{base}.{alias.name}" for alias in node.names)
    return modules


def test_project_files_are_found():
    files = _project_python_files()
    assert ADAPTER_PATH in files
    assert len(files) > 5


def test_only_adapter_imports_graph_engine():
    offenders = []
    for path in _project_python_files():
        if path == ADAPTER_PATH:
            continue
        for module in _imported_modules(path):
            if module == "graph_engine" or module.startswith("graph_engine."):
                offenders.append(f"{path.relative_to(PROJECT_ROOT)}: {module}")
    assert offenders == []


def test_only_adapter_and_tests_import_mock_engine():
    offenders = []
    tests_dir = PROJECT_ROOT / "tests"
    for path in _project_python_files():
        if path == ADAPTER_PATH or tests_dir in path.parents:
            continue
        if path.name == "mock_engine.py":
            continue
        for module in _imported_modules(path):
            if module == "services.mock_engine" or module.startswith(
                "services.mock_engine."
            ):
                offenders.append(f"{path.relative_to(PROJECT_ROOT)}: {module}")
    assert offenders == []
