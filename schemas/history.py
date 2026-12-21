"""Incident history schemas."""

from typing import Any

from schemas.common import HistoryKind, ORMModel, UTCDatetime


class HistoryEntryRead(ORMModel):
    id: int
    incident_id: int
    kind: HistoryKind
    details: dict[str, Any]
    created_at: UTCDatetime
