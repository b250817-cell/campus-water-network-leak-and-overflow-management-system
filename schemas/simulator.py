"""Fault simulator schemas."""

from pydantic import BaseModel

from schemas.common import SimulationState
from schemas.graph import RootCause


class SimulatorStatus(BaseModel):
    """Body of ``GET /api/simulator/status`` and ``POST /api/simulator/reset``."""

    state: SimulationState
    incident_id: int | None = None


class SimulatorResult(BaseModel):
    """Body of ``POST /api/simulator/mainline-b-rupture``."""

    incident_id: int
    report_ids: list[int]
    root_cause: RootCause
    recommended_valve_id: str | None = None
