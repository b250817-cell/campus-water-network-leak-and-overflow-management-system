"""Single entry point to the graph engine (Requirement 10).

The rest of the backend calls ``find_root_cause`` and ``simulate_valve`` from
this module only. At import time the adapter tries to import the configured
engine module (``config.get_settings().graph_engine_module``, default
``graph_engine``). It stays in mock mode when ``HYDROTRACE_FORCE_MOCK`` is true,
when the import fails, or when either function is missing.

In real mode every call validates the engine output. On an exception or an
invalid result the adapter logs an error and returns the mock result for that
call, so callers always receive a well-formed result with the same fields in
both modes.

Tests can call ``load_engine()`` to re-read the configuration, or
``set_engine(module_or_None)`` to inject a fake engine (``None`` selects mock
mode).
"""
from __future__ import annotations

import copy
import importlib
import logging
from types import ModuleType
from typing import Any, TypedDict

import config
from services.mock_engine import mock_find_root_cause, mock_simulate_valve

logger = logging.getLogger(__name__)

Graph = dict

MODE_REAL = "real"
MODE_MOCK = "mock"

_ROOT_CAUSE_TYPES = ("pipe", "node")


class RootCauseResult(TypedDict):
    root_cause_id: str  # pipe or node id, for example "P5"
    root_cause_type: str  # "pipe" | "node"
    label: str  # for example "Branch B Leak"
    confidence: float  # 0.0 to 1.0


class IsolationResult(TypedDict):
    valve_id: str
    starved_nodes: list[str]
    unaffected_nodes: list[str]
    impact_count: int  # number of starved wing and building nodes


# Module under use in real mode, or None in mock mode.
_engine: ModuleType | Any | None = None


# --------------------------------------------------------------------------
# Engine loading
# --------------------------------------------------------------------------
def _has_functions(module: Any) -> bool:
    return callable(getattr(module, "find_root_cause", None)) and callable(
        getattr(module, "simulate_valve", None)
    )


def set_engine(module: Any | None) -> str:
    """Install ``module`` as the real engine, or select mock mode with ``None``.

    A module that lacks ``find_root_cause`` or ``simulate_valve`` leaves the
    adapter in mock mode. Returns the resulting mode.
    """
    global _engine
    if module is None:
        _engine = None
        logger.warning("Graph adapter is in mock mode: no graph engine in use")
    elif not _has_functions(module):
        _engine = None
        logger.warning(
            "Graph adapter is in mock mode: engine module %r lacks "
            "find_root_cause or simulate_valve",
            getattr(module, "__name__", module),
        )
    else:
        _engine = module
        logger.info(
            "Graph adapter is in real mode using %r",
            getattr(module, "__name__", module),
        )
    return engine_mode()


def load_engine() -> str:
    """(Re)read settings and import the configured engine module.

    Returns the resulting mode, ``"real"`` or ``"mock"``.
    """
    global _engine
    settings = config.get_settings()
    if settings.force_mock:
        _engine = None
        logger.warning(
            "Graph adapter is in mock mode: HYDROTRACE_FORCE_MOCK is enabled"
        )
        return engine_mode()
    try:
        module = importlib.import_module(settings.graph_engine_module)
    except Exception as exc:  # ImportError, or any error raised while importing
        _engine = None
        logger.warning(
            "Graph adapter is in mock mode: cannot import graph engine module "
            "%r (%s)",
            settings.graph_engine_module,
            exc,
        )
        return engine_mode()
    return set_engine(module)


def engine_mode() -> str:
    """Return ``"real"`` when a graph engine is in use, otherwise ``"mock"``."""
    return MODE_REAL if _engine is not None else MODE_MOCK


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------
def _is_str(value: Any) -> bool:
    return isinstance(value, str)


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _is_str_list(value: Any) -> bool:
    return isinstance(value, list) and all(_is_str(item) for item in value)


def _validate_root_cause(result: Any) -> RootCauseResult:
    """Return a clean ``RootCauseResult`` or raise ``ValueError``."""
    if not isinstance(result, dict):
        raise ValueError("root cause result is not a dict")
    root_cause_id = result.get("root_cause_id")
    root_cause_type = result.get("root_cause_type")
    label = result.get("label")
    confidence = result.get("confidence")
    if not _is_str(root_cause_id) or not root_cause_id:
        raise ValueError("root_cause_id must be a non-empty string")
    if root_cause_type not in _ROOT_CAUSE_TYPES:
        raise ValueError("root_cause_type must be 'pipe' or 'node'")
    if not _is_str(label):
        raise ValueError("label must be a string")
    if not _is_number(confidence) or not 0.0 <= float(confidence) <= 1.0:
        raise ValueError("confidence must be a number between 0 and 1")
    return {
        "root_cause_id": root_cause_id,
        "root_cause_type": root_cause_type,
        "label": label,
        "confidence": float(confidence),
    }


def _validate_isolation(result: Any, valve_id: str) -> IsolationResult:
    """Return a clean ``IsolationResult`` or raise ``ValueError``."""
    if not isinstance(result, dict):
        raise ValueError("isolation result is not a dict")
    if result.get("valve_id") != valve_id:
        raise ValueError("valve_id does not match the requested valve")
    starved = result.get("starved_nodes")
    unaffected = result.get("unaffected_nodes")
    impact = result.get("impact_count")
    if not _is_str_list(starved):
        raise ValueError("starved_nodes must be a list of strings")
    if not _is_str_list(unaffected):
        raise ValueError("unaffected_nodes must be a list of strings")
    if not isinstance(impact, int) or isinstance(impact, bool) or impact < 0:
        raise ValueError("impact_count must be a non-negative integer")
    return {
        "valve_id": valve_id,
        "starved_nodes": list(starved),
        "unaffected_nodes": list(unaffected),
        "impact_count": impact,
    }


# --------------------------------------------------------------------------
# Public API
# --------------------------------------------------------------------------
def find_root_cause(graph: Graph, reports: list[dict]) -> RootCauseResult:
    """Return the most likely root cause of ``reports`` on ``graph``."""
    if _engine is not None:
        try:
            raw = _engine.find_root_cause(
                copy.deepcopy(graph), copy.deepcopy(reports)
            )
            return _validate_root_cause(raw)
        except Exception:
            logger.error(
                "Graph engine find_root_cause failed or returned an invalid "
                "result; using the mock result",
                exc_info=True,
            )
    return mock_find_root_cause(graph, reports)  # type: ignore[return-value]


def simulate_valve(graph: Graph, valve_id: str) -> IsolationResult:
    """Return the isolation result of closing ``valve_id`` on ``graph``.

    The valves already closed in ``graph`` stay closed.
    """
    if _engine is not None:
        try:
            raw = _engine.simulate_valve(copy.deepcopy(graph), valve_id)
            return _validate_isolation(raw, valve_id)
        except Exception:
            logger.error(
                "Graph engine simulate_valve failed or returned an invalid "
                "result for valve %s; using the mock result",
                valve_id,
                exc_info=True,
            )
    return mock_simulate_valve(graph, valve_id)  # type: ignore[return-value]


# Try to import the configured engine at startup (Requirement 10.3, 10.4).
load_engine()
