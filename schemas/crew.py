"""Maintenance crew schemas."""

from pydantic import BaseModel, Field

from schemas.common import CrewAvailability, ORMModel


class CrewRead(ORMModel):
    id: str
    name: str
    specialty: str
    availability: CrewAvailability
    # Incident the crew is assigned to, if any. Services fill this in when the
    # ORM object does not expose it directly.
    incident_id: int | None = None


class AssignCrewRequest(BaseModel):
    crew_id: str = Field(min_length=1)
