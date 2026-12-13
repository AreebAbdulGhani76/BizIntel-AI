import json

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.database.session import get_db
from app.graph.workflow import run_analysis
from app.models.models import AgentRun, Analysis, Dataset, Report
from app.schemas.api import (AgentRunOut, AnalysisCreate, AnalysisCreated, AnalysisOut, DatasetOut,
                             DatasetUploadOut, ReportOut)
from app.services import dataset_store
from app.services.csv_service import CSVValidationError, extract_metadata, parse_csv, preview_rows

router = APIRouter(prefix="/api")


@router.post("/datasets/upload", response_model=DatasetUploadOut)
async def upload_dataset(file: UploadFile = File(...), db: Session = Depends(get_db)):
    limit = get_settings().max_upload_mb * 1024 * 1024
    content = await file.read(limit + 1)
    try:
        df = parse_csv(file.filename or "", content)
    except CSVValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    meta = extract_metadata(df)
    ds = Dataset(filename=file.filename, columns=meta, row_count=meta["row_count"], content=content)
    db.add(ds)
    db.commit()
    db.refresh(ds)
    dataset_store.put(ds.id, df)
    return DatasetUploadOut(id=ds.id, filename=ds.filename, columns=ds.columns, row_count=ds.row_count,
                            created_at=ds.created_at, preview=preview_rows(df))


@router.get("/datasets", response_model=list[DatasetOut])
def list_datasets(db: Session = Depends(get_db)):
    rows = db.execute(select(Dataset, Dataset.content.is_not(None).label("stored"))
                      .order_by(Dataset.id.desc())).all()
    # `in_memory` keeps its old name for the frontend; it now means "can be analysed".
    return [DatasetOut(id=d.id, filename=d.filename, columns=d.columns, row_count=d.row_count,
                       created_at=d.created_at, in_memory=stored) for d, stored in rows]


@router.post("/analyses", response_model=AnalysisCreated, status_code=202)
def create_analysis(body: AnalysisCreate, db: Session = Depends(get_db)):
    """Create a pending analysis. The client then calls POST /analyses/{id}/run to execute it."""
    row = db.execute(select(Dataset.id, Dataset.content.is_not(None).label("stored"))
                     .where(Dataset.id == body.dataset_id)).first()
    if not row:
        raise HTTPException(404, "Dataset not found.")
    if not row.stored:
        raise HTTPException(409, "This dataset's file is not stored on the server. Please re-upload the CSV.")
    a = Analysis(dataset_id=row.id, objective=body.objective.strip(), status="pending")
    db.add(a)
    db.commit()
    return AnalysisCreated(analysis_id=a.id, status=a.status)


@router.post("/analyses/{analysis_id}/run", response_model=AnalysisCreated)
def execute_analysis(analysis_id: int, db: Session = Depends(get_db)):
    """Run a pending analysis to completion inside this request.

    The work happens in the request (not a background thread) so it also works on serverless
    hosts, which stop a function once it has responded. The client keeps this request open and
    polls GET /analyses/{id} for progress meanwhile."""
    # Claim the run atomically so a retried or duplicate call can't start it twice.
    claimed = db.execute(update(Analysis).where(Analysis.id == analysis_id, Analysis.status == "pending")
                         .values(status="starting")).rowcount
    db.commit()
    if not claimed:
        if not db.get(Analysis, analysis_id):
            raise HTTPException(404, "Analysis not found.")
        raise HTTPException(409, "This analysis has already been started.")
    a = db.scalar(select(Analysis).where(Analysis.id == analysis_id).options(selectinload(Analysis.dataset)))
    run_analysis(a.id, a.dataset_id, a.dataset.filename, a.objective)
    db.expire_all()
    return AnalysisCreated(analysis_id=analysis_id, status=db.get(Analysis, analysis_id).status)


def _runs_out(runs: list[AgentRun]) -> list[AgentRunOut]:
    return [AgentRunOut(id=r.id, agent_name=r.agent_name, status=r.status, assigned_task=r.assigned_task,
                        result=r.result, started_at=r.started_at, completed_at=r.completed_at,
                        findings=[{"id": f.id, "review_status": f.review_status, "findings": f.findings}
                                  for f in r.findings])
            for r in runs]


def _load_analysis(db: Session, analysis_id: int) -> Analysis:
    a = db.scalar(select(Analysis).where(Analysis.id == analysis_id).options(
        selectinload(Analysis.agent_runs).selectinload(AgentRun.findings),
        selectinload(Analysis.dataset), selectinload(Analysis.report)))
    if not a:
        raise HTTPException(404, "Analysis not found.")
    return a


def _analysis_out(a: Analysis, include_agents: bool) -> AnalysisOut:
    return AnalysisOut(id=a.id, dataset_id=a.dataset_id, dataset_filename=a.dataset.filename if a.dataset else None,
                       objective=a.objective, status=a.status, supervisor_plan=a.supervisor_plan,
                       created_at=a.created_at, agents=_runs_out(a.agent_runs) if include_agents else [],
                       has_report=a.report is not None)


ACTIVE_STATUSES = ("pending", "starting", "inspecting", "planning", "analyzing", "reviewing", "strategizing",
                   "finalizing")


def _fail_stale_runs(db: Session) -> None:
    """Mark runs that can no longer finish as failed, so the UI doesn't wait on them forever."""
    db.execute(text(
        "UPDATE analyses SET status = 'failed', supervisor_plan = COALESCE(supervisor_plan, '{}'::jsonb) "
        "|| jsonb_build_object('error', 'The analysis did not finish in time. Please run it again.') "
        "WHERE status = ANY(:active) AND created_at < now() - make_interval(mins => :mins)"),
        {"active": list(ACTIVE_STATUSES), "mins": get_settings().stale_run_minutes})
    db.commit()


@router.get("/analyses", response_model=list[AnalysisOut])
def list_analyses(db: Session = Depends(get_db)):
    _fail_stale_runs(db)
    rows = db.scalars(select(Analysis).order_by(Analysis.id.desc()).limit(100).options(
        selectinload(Analysis.dataset), selectinload(Analysis.report))).all()
    return [_analysis_out(a, include_agents=False) for a in rows]


@router.get("/analyses/{analysis_id}", response_model=AnalysisOut)
def get_analysis(analysis_id: int, db: Session = Depends(get_db)):
    _fail_stale_runs(db)
    return _analysis_out(_load_analysis(db, analysis_id), include_agents=True)


@router.get("/analyses/{analysis_id}/agents", response_model=list[AgentRunOut])
def get_agents(analysis_id: int, db: Session = Depends(get_db)):
    return _runs_out(_load_analysis(db, analysis_id).agent_runs)


@router.get("/analyses/{analysis_id}/report", response_model=ReportOut)
def get_report(analysis_id: int, db: Session = Depends(get_db)):
    r = db.scalar(select(Report).where(Report.analysis_id == analysis_id))
    if not r:
        raise HTTPException(404, "Report not available yet.")
    return ReportOut(analysis_id=analysis_id, report=json.loads(r.report_content), charts=r.charts_data or [],
                     created_at=r.created_at)


@router.get("/analyses/{analysis_id}/report.pdf")
def get_report_pdf(analysis_id: int, db: Session = Depends(get_db)):
    """The stored report rendered as a downloadable PDF."""
    from app.services.pdf_report import build_report_pdf  # imported lazily: only this route needs reportlab

    r = db.scalar(select(Report).where(Report.analysis_id == analysis_id))
    if not r:
        raise HTTPException(404, "Report not available yet.")
    pdf = build_report_pdf(analysis_id, json.loads(r.report_content), r.created_at)
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="bizintel-report-{analysis_id}.pdf"',
        "Cache-Control": "no-store",
    })


@router.get("/stats")
def stats(db: Session = Depends(get_db)):
    return {
        "datasets": db.scalar(select(func.count(Dataset.id))),
        "analyses": db.scalar(select(func.count(Analysis.id))),
        "completed": db.scalar(select(func.count(Analysis.id)).where(Analysis.status == "completed")),
        "failed": db.scalar(select(func.count(Analysis.id)).where(Analysis.status == "failed")),
    }
