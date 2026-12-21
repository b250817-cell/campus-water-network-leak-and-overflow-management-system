"""REST routes under ``/api/simulator``."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from schemas.simulator import SimulatorResult, SimulatorStatus
from services import simulator_service

router = APIRouter(prefix="/api/simulator", tags=["simulator"])


@router.post("/mainline-b-rupture", response_model=SimulatorResult)
async def trigger_mainline_b_rupture(db: Session = Depends(get_db)):
    """Run the Mainline B Rupture scenario (HTTP 409 unless the state is idle)."""
    return await simulator_service.trigger(db)


@router.post("/reset", response_model=SimulatorStatus)
async def reset_simulator(db: Session = Depends(get_db)):
    """Return the demo to a clean idle state."""
    return await simulator_service.reset(db)


@router.get("/status", response_model=SimulatorStatus)
def get_simulator_status(db: Session = Depends(get_db)):
    """Current simulation state and incident id."""
    return simulator_service.get_status(db)
