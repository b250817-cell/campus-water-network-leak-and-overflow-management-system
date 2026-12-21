"""Graph adapter result schemas (root cause and valve isolation)."""

from pydantic import BaseModel, Field

from schemas.common import RootCauseType


class RootCause(BaseModel):
    """Output of ``find_root_cause``."""

    root_cause_id: str = Field(examples=["P5"])
    root_cause_type: RootCauseType
    label: str = Field(examples=["Branch B Leak"])
    confidence: float = Field(ge=0.0, le=1.0)


class IsolationResult(BaseModel):
    """Output of ``simulate_valve``."""

    valve_id: str
    starved_nodes: list[str]
    unaffected_nodes: list[str]
    impact_count: int = Field(ge=0)
