"""Maintenance crew routes under ``/api/crews``.

Assigning a crew to an incident lives in the incidents router
(``POST /api/incidents/{id}/assign-crew``).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from database import get_db
from schemas.common import CrewAvailability
from schemas.crew import CrewRead
from services import crew_service

router = APIRouter(prefix="/api/crews", tags=["crews"])


@router.get("", response_model=list[CrewRead])
def list_crews(
    availability: CrewAvailability | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[CrewRead]:
    """List crews ordered by id, optionally filtered by availability."""
    return crew_service.list_crews(db, availability)
