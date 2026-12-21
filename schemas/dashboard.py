"""Dashboard summary schemas."""

from pydantic import BaseModel, Field

from schemas.common import NodeStatus, SimulationState


class CriticalAlert(BaseModel):
    """A starved academic building."""

    building_id: str
    label: str
    status: NodeStatus = NodeStatus.starved


class DashboardSummary(BaseModel):
    """Body of ``GET /api/dashboard/summary``."""

    open_reports: int = Field(ge=0)
    active_incidents: int = Field(ge=0)
    closed_valves: int = Field(ge=0)
    starved_nodes: int = Field(ge=0)
    simulation_state: SimulationState
    critical_alerts: list[CriticalAlert] = Field(default_factory=list)
