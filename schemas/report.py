"""Report request and response schemas."""

from pydantic import BaseModel, Field

from schemas.common import (
    ORMModel,
    ReportSource,
    ReportStatus,
    ReportType,
    UTCDatetime,
)


class ReportCreate(BaseModel):
    """Body of ``POST /api/reports``."""

    building_id: str = Field(min_length=1, examples=["B1"])
    report_type: ReportType
    description: str = Field(min_length=1, max_length=2000)
    reporter_name: str | None = Field(default=None, max_length=200)


class ReportUpdate(BaseModel):
    """Body of ``PATCH /api/reports/{report_id}``."""

    status: ReportStatus


class ReportRead(ORMModel):
    id: int
    building_id: str
    report_type: ReportType
    description: str
    reporter_name: str | None = None
    status: ReportStatus
    source: ReportSource
    incident_id: int | None = None
    created_at: UTCDatetime
    updated_at: UTCDatetime
