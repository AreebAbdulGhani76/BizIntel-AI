"""Data Analyst and Financial Analyst worker agents.

Each worker runs approved deterministic Pandas tools chosen by the Supervisor,
then uses the LLM only to interpret the computed results into findings."""
import pandas as pd

from app.agents.common import GROUNDING_RULES, compact, strip_charts
from app.core.llm import structured_call
from app.schemas.agents import WorkerFindings
from app.services.analysis_tools import AGENT_TOOLS, run_tools

ROLE_PROMPTS = {
    "data_analyst": (
        "You are the Data Analyst agent in a business intelligence team. You interpret dataset profiling, "
        "data quality (missing values, duplicates), distributions, outliers and trends."
    ),
    "financial_analyst": (
        "You are the Financial Analyst agent in a business intelligence team. You interpret revenue, expense, "
        "profit, margin, financial trends, anomalies and segment performance. If a metric is listed under "
        "cannot_calculate or marked unavailable, state explicitly that it cannot be calculated."
    ),
}


def run_worker(agent: str, df: pd.DataFrame, task: dict, objective: str, feedback: str | None = None) -> dict:
    roles = task.get("column_roles") or None
    tool_output = run_tools(agent, df, task.get("tools", []), task.get("focus_columns") or None, roles)

    user = (
        f"User objective: {objective}\n"
        f"Your assigned task from the Supervisor: {task.get('instructions')}\n"
        + (f"Supervisor revision feedback (address this): {feedback}\n" if feedback else "")
        + f"Computed results (from deterministic Pandas tools):\n{compact(strip_charts(tool_output))}\n\n"
        "Produce 3-7 concise, specific findings relevant to the objective."
    )
    findings = structured_call(WorkerFindings, f"{ROLE_PROMPTS[agent]}\n{GROUNDING_RULES}", user)
    return {
        "agent": agent,
        "tools_run": tool_output["tools_run"],
        "tool_errors": tool_output["errors"],
        "metrics": tool_output["results"],
        "charts": tool_output["charts"],
        "findings": findings.model_dump(),
    }


def allowed_tools(agent: str) -> list[str]:
    return list(AGENT_TOOLS[agent])
