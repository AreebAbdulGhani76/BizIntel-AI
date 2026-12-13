"""LangGraph orchestration for BizIntel AI.

START -> inspect_dataset -> supervisor_plan -> (Send: parallel data_analyst / financial_analyst)
      -> supervisor_review -> [one optional revision: Send back to analysts -> supervisor_review]
      -> business_strategist (if selected) -> final_review -> generate_report -> END
"""
from __future__ import annotations

import json
import logging
import operator
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from app.agents import supervisor
from app.agents.strategist import run_strategist
from app.agents.workers import run_worker
from app.database.session import session_scope
from app.models.models import Report
from app.services import dataset_store, run_log
from app.services.csv_service import extract_metadata, to_jsonable

log = logging.getLogger(__name__)
MAX_REVISIONS = 1


def merge_dicts(a: dict, b: dict) -> dict:
    return {**(a or {}), **(b or {})}


class GraphState(TypedDict, total=False):
    analysis_id: int
    dataset_id: int
    filename: str
    objective: str
    metadata: dict
    plan: dict
    results: Annotated[dict, merge_dicts]          # agent_name -> worker output
    finding_ids: Annotated[dict, merge_dicts]      # agent_name -> finding row id
    review: dict
    revision_count: int
    revision_log: Annotated[list, operator.add]
    strategy: dict | None
    final: dict


class WorkerInput(TypedDict):
    analysis_id: int
    dataset_id: int
    objective: str
    task: dict
    feedback: str | None
    revision: bool


# --------------------------------------------------------------------------- nodes
def inspect_dataset(state: GraphState) -> dict:
    run_log.set_status(state["analysis_id"], "inspecting")
    df = dataset_store.get(state["dataset_id"])
    if df is None:
        raise RuntimeError("This dataset's file is not stored on the server. Please re-upload the CSV.")
    return {"metadata": extract_metadata(df), "revision_count": 0}


def supervisor_plan(state: GraphState) -> dict:
    aid = state["analysis_id"]
    run_log.set_status(aid, "planning")
    run_id = run_log.start_run(aid, "supervisor", {"stage": "planning", "objective": state["objective"]})
    try:
        p = supervisor.plan(state["objective"], state["filename"], state["metadata"])
    except Exception as exc:
        run_log.finish_run(run_id, {"error": str(exc)}, status="failed")
        raise
    plan = p.model_dump()
    run_log.finish_run(run_id, {"decision": "plan_created", **plan})
    run_log.set_status(aid, "analyzing", plan=plan)
    return {"plan": plan}


def _worker_node(agent: str):
    def node(inp: WorkerInput) -> dict:
        df = dataset_store.get(inp["dataset_id"])
        task = {**inp["task"], "revision": inp["revision"], "feedback": inp["feedback"]}
        run_id = run_log.start_run(inp["analysis_id"], agent, task)
        try:
            out = run_worker(agent, df, inp["task"], inp["objective"], inp["feedback"])
        except Exception as exc:
            run_log.finish_run(run_id, {"error": str(exc)}, status="failed")
            raise
        stored = {k: v for k, v in out.items() if k != "charts"} | {"chart_count": len(out["charts"])}
        fid = run_log.finish_run(run_id, stored, findings=out["findings"])
        return {"results": {agent: out}, "finding_ids": {agent: fid}}
    node.__name__ = agent
    return node


def supervisor_review(state: GraphState) -> dict:
    aid = state["analysis_id"]
    run_log.set_status(aid, "reviewing")
    revision_allowed = state.get("revision_count", 0) < MAX_REVISIONS
    run_id = run_log.start_run(aid, "supervisor", {"stage": "review", "revision_allowed": revision_allowed,
                                                    "reviewing": list(state["results"])})
    r = supervisor.review(state["objective"], state["plan"], state["results"], revision_allowed)
    review = r.model_dump()
    decision = "revision_requested" if r.revisions else "approved"
    run_log.finish_run(run_id, {"decision": decision, **review})

    revised_agents = {x.agent for x in r.revisions}
    for agent, fid in state.get("finding_ids", {}).items():
        run_log.set_review_status([fid], "revision_requested" if agent in revised_agents else "approved")

    update: dict[str, Any] = {"review": review}
    if r.revisions:
        update["revision_count"] = state.get("revision_count", 0) + 1
        update["revision_log"] = [review]
    return update


def business_strategist(state: GraphState) -> dict:
    aid = state["analysis_id"]
    run_log.set_status(aid, "strategizing")
    brief = state["plan"].get("strategist_brief")
    run_id = run_log.start_run(aid, "business_strategist",
                               {"instructions": brief, "inputs_from": list(state["results"])})
    try:
        strategy = run_strategist(state["objective"], brief, state["results"])
    except Exception as exc:
        run_log.finish_run(run_id, {"error": str(exc)}, status="failed")
        raise
    fid = run_log.finish_run(run_id, strategy, findings=strategy)
    return {"strategy": strategy, "finding_ids": {"business_strategist": fid}}


def final_review(state: GraphState) -> dict:
    aid = state["analysis_id"]
    run_log.set_status(aid, "finalizing")
    run_id = run_log.start_run(aid, "supervisor", {"stage": "final_review"})
    overview = dataset_overview(state)
    final = supervisor.final_review(state["objective"], overview, state["results"], state.get("strategy"))
    run_log.set_review_status([fid for fid in state.get("finding_ids", {}).values() if fid],
                              "approved" if final.approved else "approved_with_notes")
    run_log.finish_run(run_id, {"decision": "report_approved" if final.approved else "approved_with_notes",
                                "approved": final.approved, "notes": final.final_review_notes})
    return {"final": final.model_dump()}


def generate_report(state: GraphState) -> dict:
    aid = state["analysis_id"]
    results = state["results"]
    charts, seen = [], set()
    for agent in ("financial_analyst", "data_analyst"):
        for c in results.get(agent, {}).get("charts", []):
            if c["id"] not in seen and c["data"]:
                seen.add(c["id"])
                charts.append({**c, "agent": agent})
    da_metrics = results.get("data_analyst", {}).get("metrics", {})
    content = {
        **state["final"],
        "objective": state["objective"],
        "dataset_type": state["plan"]["dataset_type"],
        "dataset_overview": dataset_overview(state),
        "data_quality": {
            "missing_values": da_metrics.get("missing_values"),
            "duplicates": da_metrics.get("duplicates"),
            "outliers": da_metrics.get("outlier_detection"),
        },
        "financial_metrics": results.get("financial_analyst", {}).get("metrics", {}).get("financial_metrics"),
        "agent_findings": {a: r["findings"] for a, r in results.items()},
        "strategy": state.get("strategy"),
        "agents_used": state["plan"]["selected_agents"],
        "revisions": len(state.get("revision_log", [])),
    }
    with session_scope() as db:
        db.add(Report(analysis_id=aid, report_content=json.dumps(to_jsonable(content)), charts_data=to_jsonable(charts)))
    run_log.set_status(aid, "completed")
    return {}


def dataset_overview(state: GraphState) -> dict:
    m = state["metadata"]
    kinds: dict[str, int] = {}
    for c in m["columns"]:
        kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
    dates = [c for c in m["columns"] if c["kind"] == "date"]
    return {
        "filename": state["filename"],
        "rows": m["row_count"],
        "columns": m["column_count"],
        "column_types": kinds,
        "missing_cells": sum(c["missing"] for c in m["columns"]),
        "date_range": [dates[0]["min"], dates[0]["max"]] if dates else None,
    }


# --------------------------------------------------------------------------- routing
def _send_workers(state: GraphState, tasks: list[dict], feedback: dict[str, str] | None, revision: bool) -> list[Send]:
    return [
        Send(t["agent"], WorkerInput(analysis_id=state["analysis_id"], dataset_id=state["dataset_id"],
                                     objective=state["objective"], task=t,
                                     feedback=(feedback or {}).get(t["agent"]), revision=revision))
        for t in tasks
    ]


def after_strategy_target(state: GraphState) -> str:
    return "business_strategist" if "business_strategist" in state["plan"]["selected_agents"] else "final_review"


def route_after_plan(state: GraphState):
    """Dynamic agent selection: fan out only to the analysts the Supervisor chose."""
    tasks = state["plan"]["tasks"]
    if not tasks:
        return after_strategy_target(state)
    return _send_workers(state, tasks, None, revision=False)


def route_after_review(state: GraphState):
    revisions = state["review"].get("revisions") or []
    if revisions:
        by_agent = {t["agent"]: t for t in state["plan"]["tasks"]}
        tasks, feedback = [], {}
        for rv in revisions:
            base = dict(by_agent[rv["agent"]])
            base["tools"] = list(dict.fromkeys(base["tools"] + rv.get("additional_tools", [])))
            base["focus_columns"] = list(dict.fromkeys(base.get("focus_columns", []) + rv.get("focus_columns", [])))
            tasks.append(base)
            feedback[rv["agent"]] = rv["feedback"]
        return _send_workers(state, tasks, feedback, revision=True)
    return after_strategy_target(state)


def build_graph():
    g = StateGraph(GraphState)
    g.add_node("inspect_dataset", inspect_dataset)
    g.add_node("supervisor_plan", supervisor_plan)
    g.add_node("data_analyst", _worker_node("data_analyst"))
    g.add_node("financial_analyst", _worker_node("financial_analyst"))
    g.add_node("supervisor_review", supervisor_review)
    g.add_node("business_strategist", business_strategist)
    g.add_node("final_review", final_review)
    g.add_node("generate_report", generate_report)

    g.add_edge(START, "inspect_dataset")
    g.add_edge("inspect_dataset", "supervisor_plan")
    targets = ["data_analyst", "financial_analyst", "business_strategist", "final_review"]
    g.add_conditional_edges("supervisor_plan", route_after_plan, targets)
    g.add_edge("data_analyst", "supervisor_review")
    g.add_edge("financial_analyst", "supervisor_review")
    g.add_conditional_edges("supervisor_review", route_after_review, targets)
    g.add_edge("business_strategist", "final_review")
    g.add_edge("final_review", "generate_report")
    g.add_edge("generate_report", END)
    return g.compile()


GRAPH = build_graph()


def run_analysis(analysis_id: int, dataset_id: int, filename: str, objective: str) -> None:
    """Run the whole graph for one analysis. Called from POST /api/analyses/{id}/run."""
    try:
        GRAPH.invoke({"analysis_id": analysis_id, "dataset_id": dataset_id, "filename": filename,
                      "objective": objective, "results": {}, "finding_ids": {}, "revision_log": []},
                     config={"recursion_limit": 30})
    except Exception as exc:
        log.exception("Analysis %s failed", analysis_id)
        try:
            from app.database.session import session_scope as scope
            from app.models.models import Analysis
            with scope() as db:
                a = db.get(Analysis, analysis_id)
                a.status = "failed"
                a.supervisor_plan = {**(a.supervisor_plan or {}), "error": f"{type(exc).__name__}: {exc}"}
        except Exception:
            log.exception("Could not record failure for analysis %s", analysis_id)
