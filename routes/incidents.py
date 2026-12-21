"""REST routes under ``/api/incidents``."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from database import get_db
from schemas.common import IncidentStatus, ReportSource
from schemas.crew import AssignCrewRequest
from schemas.history import HistoryEntryRead
from schemas.incident import IncidentCreate, IncidentDetail, IncidentSummary, IncidentUpdate
from services import incident_service

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


@router.post("", response_model=IncidentDetail, status_code=status.HTTP_201_CREATED)
async def create_incident(payload: IncidentCreate, db: Session = Depends(get_db)):
    """Create an incident from existing reports (HTTP 422 for unknown report ids)."""
    incident = await incident_service.create_incident(
        db, payload.title, payload.report_ids, ReportSource.manual
    )
    return incident_service.incident_detail(db, incident)


@router.get("", response_model=list[IncidentSummary])
def list_incidents(
    status_filter: IncidentStatus | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
):
    """All incidents, optionally only those with the given status."""
    incidents = incident_service.list_incidents(db, status_filter)
    return [incident_service.incident_summary(incident) for incident in incidents]


@router.get("/{incident_id}", response_model=IncidentDetail)
def get_incident(incident_id: int, db: Session = Depends(get_db)):
    """One incident with reports, crew, isolation and history (HTTP 404 if unknown)."""
    incident = incident_service.get_incident(db, incident_id)
    return incident_service.incident_detail(db, incident)


@router.patch("/{incident_id}", response_model=IncidentDetail)
async def update_incident(
    incident_id: int, payload: IncidentUpdate, db: Session = Depends(get_db)
):
    """Change the incident status (HTTP 404 if unknown, 422 for a bad status)."""
    incident = await incident_service.update_status(db, incident_id, payload.status)
    return incident_service.incident_detail(db, incident)


@router.get("/{incident_id}/history", response_model=list[HistoryEntryRead])
def get_incident_history(incident_id: int, db: Session = Depends(get_db)):
    """History entries of the incident, oldest first (HTTP 404 if unknown)."""
    entries = incident_service.list_history(db, incident_id)
    return [HistoryEntryRead.model_validate(entry) for entry in entries]


@router.post("/{incident_id}/assign-crew", response_model=IncidentDetail)
async def assign_crew(
    incident_id: int, payload: AssignCrewRequest, db: Session = Depends(get_db)
):
    """Assign an available crew (HTTP 404 for unknown ids, 409 if already assigned)."""
    incident = await incident_service.assign_crew(db, incident_id, payload.crew_id)
    return incident_service.incident_detail(db, incident)
