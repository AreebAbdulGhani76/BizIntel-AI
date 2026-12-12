"""Persistence of agent execution steps. Every node of the graph records its
work here so the UI shows real execution state."""
from app.database.session import session_scope
from app.models.models import AgentRun, Analysis, Finding, utcnow
from app.services.csv_service import to_jsonable


def set_status(analysis_id: int, status: str, plan: dict | None = None) -> None:
    with session_scope() as db:
        a = db.get(Analysis, analysis_id)
        a.status = status
        if plan is not None:
            a.supervisor_plan = to_jsonable(plan)


def start_run(analysis_id: int, agent_name: str, task: dict) -> int:
    with session_scope() as db:
        run = AgentRun(analysis_id=analysis_id, agent_name=agent_name, status="running", assigned_task=to_jsonable(task))
        db.add(run)
        db.flush()
        return run.id


def finish_run(run_id: int, result: dict, status: str = "completed", findings: dict | None = None) -> int | None:
    with session_scope() as db:
        run = db.get(AgentRun, run_id)
        run.status = status
        run.result = to_jsonable(result)
        run.completed_at = utcnow()
        if findings is not None:
            f = Finding(agent_run_id=run_id, findings=to_jsonable(findings), review_status="pending")
            db.add(f)
            db.flush()
            return f.id
    return None


def set_review_status(finding_ids: list[int], status: str) -> None:
    if not finding_ids:
        return
    with session_scope() as db:
        for fid in finding_ids:
            f = db.get(Finding, fid)
            if f:
                f.review_status = status
