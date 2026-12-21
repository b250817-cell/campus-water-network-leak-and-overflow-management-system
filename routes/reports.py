"""REST routes under ``/api/reports``."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from database import get_db
from schemas.common import ReportSource, ReportStatus, ReportType
from schemas.report import ReportCreate, ReportRead, ReportUpdate
from services import report_service

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.post("", response_model=ReportRead, status_code=status.HTTP_201_CREATED)
async def create_report(payload: ReportCreate, db: Session = Depends(get_db)):
    """Store a new ``open`` report (HTTP 422 for an unknown building)."""
    return await report_service.create_report(db, payload, ReportSource.manual)


@router.get("", response_model=list[ReportRead])
def list_reports(
    status_filter: ReportStatus | None = Query(default=None, alias="status"),
    type_filter: ReportType | None = Query(default=None, alias="type"),
    building_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """All reports matching every supplied filter."""
    return report_service.list_reports(
        db,
        status=status_filter,
        report_type=type_filter,
        building_id=building_id,
    )


@router.get("/{report_id}", response_model=ReportRead)
def get_report(report_id: int, db: Session = Depends(get_db)):
    """One report, or HTTP 404."""
    return report_service.get_report(db, report_id)


@router.patch("/{report_id}", response_model=ReportRead)
async def update_report(
    report_id: int, payload: ReportUpdate, db: Session = Depends(get_db)
):
    """Change the report status (HTTP 404 if unknown, 422 for a bad status)."""
    return await report_service.update_report_status(db, report_id, payload.status)


@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_report(report_id: int, db: Session = Depends(get_db)) -> Response:
    """Delete the report (HTTP 404 if unknown)."""
    await report_service.delete_report(db, report_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
