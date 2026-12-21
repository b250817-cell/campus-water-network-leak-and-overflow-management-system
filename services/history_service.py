"""Incident history: append entries and read them back in order.

``record`` only adds the row to the caller's session. The caller commits, so
the entry lands in the same transaction as the change it describes.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import IncidentHistory, utcnow

HISTORY_KINDS = frozenset({"created", "status_changed", "valve_action", "crew_assigned"})


def record(
    db: Session,
    incident_id: int,
    kind: Any,
    details: dict[str, Any] | None = None,
) -> IncidentHistory:
    """Add an ``IncidentHistory`` row stamped with the current UTC time.

    ``kind`` is one of ``created``, ``status_changed``, ``valve_action`` or
    ``crew_assigned`` (a ``HistoryKind`` member or its string value). The row
    is flushed so it has an ``id``, but the transaction is not committed.
    Raises ``ValueError`` for an unknown kind.
    """
    kind_value = getattr(kind, "value", kind)
    if kind_value not in HISTORY_KINDS:
        raise ValueError(f"Unknown history kind: {kind_value!r}")

    entry = IncidentHistory(
        incident_id=incident_id,
        kind=kind_value,
        details=dict(details) if details else {},
        created_at=utcnow(),
    )
    db.add(entry)
    db.flush()
    return entry


def list_for_incident(db: Session, incident_id: int) -> list[IncidentHistory]:
    """History entries of an incident ordered by ``created_at``, then ``id``."""
    stmt = (
        select(IncidentHistory)
        .where(IncidentHistory.incident_id == incident_id)
        .order_by(IncidentHistory.created_at.asc(), IncidentHistory.id.asc())
    )
    return list(db.scalars(stmt))
