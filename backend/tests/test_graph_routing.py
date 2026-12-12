"""Verifies LangGraph routing (dynamic selection, parallel fan-out, one revision cap)
with the LLM and DB replaced by test doubles. Real runs use the Groq LLM."""
from pathlib import Path

import pytest

from app.graph import workflow as W
from app.schemas.agents import (AgentTask, FinalReport, FinancialColumnRoles, RevisionRequest, StrategyOutput,
                                SupervisorPlan, SupervisorReview, WorkerFindings)
from app.services import dataset_store
from app.services.csv_service import parse_csv

SAMPLES = Path(__file__).resolve().parents[2] / "docs" / "sample_data"


@pytest.fixture
def harness(monkeypatch):
    calls = {"workers": [], "reviews": 0, "strategist": 0}
    for fn in ("set_status", "set_review_status"):
        monkeypatch.setattr(W.run_log, fn, lambda *a, **k: None)
    monkeypatch.setattr(W.run_log, "start_run", lambda *a, **k: 1)
    monkeypatch.setattr(W.run_log, "finish_run", lambda *a, **k: 1)

    class FakeSession:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def add(self, obj): calls["report"] = obj
    monkeypatch.setattr(W, "session_scope", lambda: FakeSession())

    def fake_worker(agent, df, task, objective, feedback=None):
        calls["workers"].append((agent, feedback))
        from app.agents.workers import run_tools
        out = run_tools(agent, df, task["tools"], task.get("focus_columns"), task.get("column_roles"))
        return {"agent": agent, "tools_run": out["tools_run"], "tool_errors": {}, "metrics": out["results"],
                "charts": out["charts"], "findings": WorkerFindings(summary="s", findings=[]).model_dump()}
    monkeypatch.setattr(W, "run_worker", fake_worker)
    monkeypatch.setattr(W, "run_strategist", lambda *a: calls.__setitem__("strategist", calls["strategist"] + 1)
                        or StrategyOutput(opportunities=[], risks=[], recommendations=[]).model_dump())
    monkeypatch.setattr(W.supervisor, "final_review", lambda *a: FinalReport(
        approved=True, title="t", executive_summary="e", kpis=[], key_trends=[], data_quality_notes=[],
        final_review_notes="n"))
    return calls


def _load(ds_id, name):
    dataset_store.put(ds_id, parse_csv(name, (SAMPLES / name).read_bytes()))


def _run(ds_id, name):
    W.GRAPH.invoke({"analysis_id": 1, "dataset_id": ds_id, "filename": name, "objective": "o",
                    "results": {}, "finding_ids": {}, "revision_log": []})


def test_customer_dataset_runs_only_selected_agents(harness, monkeypatch):
    _load(901, "customers.csv")
    plan = SupervisorPlan(dataset_type="customers", objective_interpretation="x", reasoning="no money columns",
                          selected_agents=["data_analyst", "business_strategist"],
                          tasks=[AgentTask(agent="data_analyst", instructions="profile", tools=["missing_values"])])
    monkeypatch.setattr(W.supervisor, "plan", lambda *a: plan)
    monkeypatch.setattr(W.supervisor, "review", lambda *a: SupervisorReview(approved=True, assessment="ok"))
    _run(901, "customers.csv")
    assert [w[0] for w in harness["workers"]] == ["data_analyst"]
    assert harness["strategist"] == 1


def test_sales_dataset_parallel_and_single_revision(harness, monkeypatch):
    _load(902, "sales_2025.csv")
    plan = SupervisorPlan(dataset_type="sales", objective_interpretation="x", reasoning="r",
                          selected_agents=["data_analyst", "financial_analyst"],
                          tasks=[AgentTask(agent="data_analyst", instructions="dq", tools=["duplicates"]),
                                 AgentTask(agent="financial_analyst", instructions="fin", tools=["financial_metrics"],
                                           column_roles=FinancialColumnRoles(revenue_column="revenue"))])
    monkeypatch.setattr(W.supervisor, "plan", lambda *a: plan)

    def review(objective, plan, results, revision_allowed):
        harness["reviews"] += 1
        if revision_allowed:
            return SupervisorReview(approved=False, assessment="need more",
                                    revisions=[RevisionRequest(agent="financial_analyst", feedback="add trends",
                                                               additional_tools=["financial_trends"])])
        return SupervisorReview(approved=True, assessment="ok")
    monkeypatch.setattr(W.supervisor, "review", review)
    _run(902, "sales_2025.csv")
    agents = [w[0] for w in harness["workers"]]
    assert sorted(agents[:2]) == ["data_analyst", "financial_analyst"]
    assert agents[2:] == ["financial_analyst"] and harness["workers"][2][1] == "add trends"
    assert harness["reviews"] == 2           # capped at one revision cycle
    assert harness["strategist"] == 0        # not selected -> skipped
    assert "report" in harness
