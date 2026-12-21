"""Valve schemas."""

from pydantic import BaseModel

from schemas.common import ORMModel, ValveState


class ValveRead(ORMModel):
    """Valve as returned by ``/api/valves``."""

    id: str
    label: str
    state: ValveState
    # Nodes starved when this valve is closed. Filled in by the valve service.
    controlled_nodes: list[str] = []


class ValveRecord(ORMModel):
    """Stored valve record as returned by ``GET /api/topology/valves``."""

    id: str
    label: str
    state: ValveState
    pos_x: float
    pos_y: float


class ValveActionRequest(BaseModel):
    """Optional body of the toggle and simulate-close endpoints."""

    incident_id: int | None = None
