"""Shared enums, the ORM base model, and the UTC timestamp type."""

from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Any

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, PlainSerializer


# --------------------------------------------------------------------------
# Timestamps: accepted as aware or naive datetimes (naive values are treated
# as UTC, which is how SQLite returns them) and always serialized as
# ISO 8601 UTC with a "Z" suffix.
# --------------------------------------------------------------------------
def _to_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def format_utc(value: datetime) -> str:
    """Format a datetime as ISO 8601 UTC with a ``Z`` suffix."""
    return _to_utc(value).isoformat().replace("+00:00", "Z")


UTCDatetime = Annotated[
    datetime,
    AfterValidator(_to_utc),
    PlainSerializer(format_utc, return_type=str, when_used="always"),
]


# --------------------------------------------------------------------------
# Enums (string valued, so they serialize as plain JSON strings).
# --------------------------------------------------------------------------
class ReportType(str, Enum):
    leak = "leak"
    overflow = "overflow"
    low_pressure = "low_pressure"


class ReportStatus(str, Enum):
    open = "open"
    merged = "merged"
    resolved = "resolved"
    dismissed = "dismissed"


class ReportSource(str, Enum):
    manual = "manual"
    simulator = "simulator"


class IncidentStatus(str, Enum):
    open = "open"
    investigating = "investigating"
    crew_assigned = "crew_assigned"
    isolated = "isolated"
    resolved = "resolved"


class HistoryKind(str, Enum):
    created = "created"
    status_changed = "status_changed"
    valve_action = "valve_action"
    crew_assigned = "crew_assigned"


class ValveState(str, Enum):
    open = "open"
    closed = "closed"


class CrewAvailability(str, Enum):
    available = "available"
    assigned = "assigned"


class NodeType(str, Enum):
    tank = "tank"
    junction = "junction"
    building = "building"
    wing = "wing"
    valve = "valve"


class NodeStatus(str, Enum):
    healthy = "healthy"
    fault = "fault"
    isolated = "isolated"
    starved = "starved"


class EdgeStatus(str, Enum):
    healthy = "healthy"
    fault = "fault"
    isolated = "isolated"


class BuildingKind(str, Enum):
    wing = "wing"
    block = "block"
    lab = "lab"
    hostel = "hostel"


class RootCauseType(str, Enum):
    pipe = "pipe"
    node = "node"


class SimulationState(str, Enum):
    idle = "idle"
    running = "running"
    completed = "completed"


# --------------------------------------------------------------------------
# Base models
# --------------------------------------------------------------------------
class ORMModel(BaseModel):
    """Base for response models that can be built from SQLAlchemy objects."""

    model_config = ConfigDict(from_attributes=True)


class ErrorResponse(BaseModel):
    """Shape of every error body (Requirement 14.5)."""

    detail: Any = Field(description="Error message, or a list of validation errors for HTTP 422.")
