"""Maintenance crew logic: list, assign, and release crews.

``assign_crew`` and ``release_crew`` are self-contained (they commit and
broadcast ``crew.updated``). ``incident_service`` reuses the synchronous cores
``apply_assignment`` and ``release_crew_for_incident``, which never commit or
broadcast, so it can add history entries and incident/topology events in the
same transaction and then call ``broadcast_crew_updated`` itself.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from models import Crew, Incident
from schemas.crew import CrewRead
from services.live_manager import live

logger = logging.getLogger(__name__)

AVAILABLE = "available"
ASSIGNED = "assigned"
CREW_ASSIGNED_STATUS = "crew_assigned"


# --------------------------------------------------------------------------
# Payload helpers
# --------------------------------------------------------------------------
def assigned_incident_id(db: Session, crew: Crew) -> int | None:
    """Id of the unresolved incident the crew is working on, or None.

    ``Incident.crew_id`` is kept after an incident is resolved, so only a crew
    that is currently ``assigned`` reports an incident, and resolved incidents
    are ignored.
    """
    if crew.availability != ASSIGNED:
        return None
    return db.scalars(
        select(Incident.id)
        .where(Incident.crew_id == crew.id, Incident.status != "resolved")
        .order_by(Incident.id.desc())
        .limit(1)
    ).first()


def crew_to_read(db: Session, crew: Crew) -> CrewRead:
    """Build a ``CrewRead`` with ``incident_id`` filled in."""
    return CrewRead(
        id=crew.id,
        name=crew.name,
        specialty=crew.specialty,
        availability=crew.availability,
        incident_id=assigned_incident_id(db, crew),
    )


def crew_payload(db: Session, crew: Crew) -> dict[str, Any]:
    """JSON-ready crew dictionary, used for responses and ``crew.updated``."""
    return crew_to_read(db, crew).model_dump(mode="json")


async def broadcast_crew_updated(db: Session, crew: Crew) -> None:
    """Send ``crew.updated`` for a crew. Call after the commit."""
    await live.broadcast("crew.updated", crew_payload(db, crew))


# --------------------------------------------------------------------------
# Listing
# --------------------------------------------------------------------------
def list_crews(db: Session, availability: str | None = None) -> list[CrewRead]:
    """All crews ordered by id, optionally filtered by availability."""
    stmt = select(Crew).order_by(Crew.id)
    if availability is not None:
        stmt = stmt.where(Crew.availability == getattr(availability, "value", availability))
    return [crew_to_read(db, crew) for crew in db.scalars(stmt)]


# --------------------------------------------------------------------------
# Synchronous cores (no commit, no broadcast, no history)
# --------------------------------------------------------------------------
def apply_assignment(db: Session, incident: Incident, crew: Crew) -> None:
    """Assign ``crew`` to ``incident`` in the session without committing.

    Raises HTTP 409 and changes nothing when the crew is already assigned.
    """
    if crew.availability == ASSIGNED:
        raise HTTPException(status_code=409, detail="Crew already assigned")
    crew.availability = ASSIGNED
    incident.crew_id = crew.id
    incident.status = CREW_ASSIGNED_STATUS
    db.add_all([crew, incident])


def release_crew_for_incident(db: Session, incident: Incident) -> Crew | None:
    """Mark the incident's crew ``available`` without committing.

    Returns the crew that was released, or None when the incident has no crew,
    the crew no longer exists, or the crew was already available. The
    incident's ``crew_id`` is left in place as a record of who worked on it.
    """
    if incident.crew_id is None:
        return None
    crew = db.get(Crew, incident.crew_id)
    if crew is None or crew.availability != ASSIGNED:
        return None
    crew.availability = AVAILABLE
    db.add(crew)
    return crew


# --------------------------------------------------------------------------
# Self-contained async operations
# --------------------------------------------------------------------------
def _load_incident(db: Session, incident_id: int) -> Incident:
    incident = db.get(Incident, incident_id)
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident


def _load_crew(db: Session, crew_id: str) -> Crew:
    crew = db.get(Crew, crew_id)
    if crew is None:
        raise HTTPException(status_code=404, detail="Crew not found")
    return crew


async def assign_crew(db: Session, incident_id: int, crew_id: str) -> Incident:
    """Assign a crew to an incident, commit, and broadcast ``crew.updated``.

    404 for an unknown incident or crew, 409 when the crew is already assigned.
    Writes no incident history and sends no incident or topology events.
    """
    incident = _load_incident(db, incident_id)
    crew = _load_crew(db, crew_id)
    apply_assignment(db, incident, crew)  # raises 409 before any change
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    await broadcast_crew_updated(db, crew)
    return incident


async def release_crew(db: Session, incident_id: int) -> Crew | None:
    """Release the crew of an incident, commit, and broadcast ``crew.updated``.

    404 for an unknown incident. Returns None (and sends nothing) when there is
    no crew to release.
    """
    incident = _load_incident(db, incident_id)
    crew = release_crew_for_incident(db, incident)
    if crew is None:
        return None
    try:
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise
    await broadcast_crew_updated(db, crew)
    return crew
