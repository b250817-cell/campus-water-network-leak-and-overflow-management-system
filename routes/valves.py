"""REST routes under ``/api/valves``."""

from __future__ import annotations

from fastapi import APIRouter, Body, Depends
from sqlalchemy.orm import Session

from database import get_db
from schemas.graph import IsolationResult
from schemas.valve import ValveActionRequest, ValveRead
from services import valve_service

router = APIRouter(prefix="/api/valves", tags=["valves"])


@router.get("", response_model=list[ValveRead])
def list_valves(db: Session = Depends(get_db)):
    """Every valve with the nodes it controls."""
    return valve_service.list_valves(db)


@router.get("/{valve_id}", response_model=ValveRead)
def get_valve(valve_id: str, db: Session = Depends(get_db)):
    """One valve, or HTTP 404."""
    return valve_service.get_valve(db, valve_id)


@router.post("/{valve_id}/toggle", response_model=ValveRead)
async def toggle_valve(
    valve_id: str,
    payload: ValveActionRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    """Flip the valve state. The body is optional; ``incident_id`` records history."""
    incident_id = payload.incident_id if payload is not None else None
    return await valve_service.toggle(db, valve_id, incident_id)


@router.post("/{valve_id}/simulate-close", response_model=IsolationResult)
def simulate_close_valve(
    valve_id: str,
    payload: ValveActionRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    """Preview closing the valve without changing anything (HTTP 404 if unknown)."""
    return valve_service.simulate_close(db, valve_id)
