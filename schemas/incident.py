"""Incident request and response schemas."""

from pydantic import BaseModel, Field

from schemas.common import IncidentStatus, ORMModel, ReportSource, RootCauseType, UTCDatetime
from schemas.crew import CrewRead
from schemas.graph import IsolationResult
from schemas.history import HistoryEntryRead
from schemas.report import ReportRead


class IncidentCreate(BaseModel):
    """Body of ``POST /api/incidents``."""

    title: str = Field(min_length=1, max_length=200)
    report_ids: list[int] = Field(min_length=1)


class IncidentUpdate(BaseModel):
    """Body of ``PATCH /api/incidents/{incident_id}``."""

    status: IncidentStatus


class IncidentSummary(ORMModel):
    """Incident as listed by ``GET /api/incidents`` and sent in live events."""

    id: int
    title: str
    status: IncidentStatus
    source: ReportSource
    root_cause_id: str | None = None
    root_cause_type: RootCauseType | None = None
    root_cause_label: str | None = None
    root_cause_confidence: float | None = None
    recommended_valve_id: str | None = None
    crew_id: str | None = None
    created_at: UTCDatetime
    updated_at: UTCDatetime


class IncidentDetail(IncidentSummary):
    """Incident as returned by ``GET /api/incidents/{incident_id}``."""

    isolation: IsolationResult | None = None
    reports: list[ReportRead] = Field(default_factory=list)
    crew: CrewRead | None = None
    history: list[HistoryEntryRead] = Field(default_factory=list)
