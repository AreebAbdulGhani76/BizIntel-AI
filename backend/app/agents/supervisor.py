"""Supervisor agent: plans, delegates, reviews and approves."""
from app.agents.common import GROUNDING_RULES, compact, metadata_for_prompt
from app.core.llm import structured_call
from app.schemas.agents import FinalReport, SupervisorPlan, SupervisorReview
from app.services.analysis_tools import AGENT_TOOLS

AGENT_CATALOG = """Available agents:
- data_analyst: dataset profiling, missing values, duplicates, numeric summaries, categorical distributions,
  outliers, time trends. Approved tools: {data_tools}
- financial_analyst: revenue, expenses, profit, margins, financial trends, anomalies, segment performance.
  ONLY useful if the dataset has monetary columns (revenue/sales/price*quantity/cost/expense/profit/amount).
  Approved tools: {fin_tools}
- business_strategist: turns analyst findings into opportunities, risks and recommendations. Runs after the
  analysts. Select it whenever the objective asks for business insight, strategy, recommendations or decisions."""

PLANNER_SYSTEM = (
    "You are the Supervisor of a multi-agent business intelligence team. Inspect the dataset metadata and the "
    "user objective, identify the dataset type, and select ONLY the agents that are needed. Do not select "
    "financial_analyst for datasets without monetary columns. Do not select data_analyst if the objective is "
    "purely financial and data quality is not relevant, but prefer including it when data quality or "
    "non-financial patterns matter. Create one task per selected analyst with specific instructions, a subset "
    "of that agent's approved tools, and exact column names from the metadata. For financial_analyst, map "
    "column_roles to exact existing column names (leave null when no such column exists)."
)


def plan(objective: str, filename: str, metadata: dict) -> SupervisorPlan:
    catalog = AGENT_CATALOG.format(data_tools=", ".join(AGENT_TOOLS["data_analyst"]),
                                   fin_tools=", ".join(AGENT_TOOLS["financial_analyst"]))
    user = (
        f"{catalog}\n\nUser objective: {objective}\nFile: {filename}\nRows: {metadata['row_count']}\n"
        f"Column metadata: {compact(metadata_for_prompt(metadata), 6000)}"
    )
    result = structured_call(SupervisorPlan, PLANNER_SYSTEM, user)
    return sanitize_plan(result, metadata)


def sanitize_plan(p: SupervisorPlan, metadata: dict) -> SupervisorPlan:
    """Validate LLM choices against reality: drop unknown tools/columns, keep tasks and
    selected_agents consistent. Never adds agents the Supervisor did not choose."""
    columns = {c["name"] for c in metadata["columns"]}
    tasks, seen = [], set()
    for t in p.tasks:
        if t.agent == "business_strategist":
            p.strategist_brief = p.strategist_brief or t.instructions
            continue
        if t.agent in seen or t.agent not in p.selected_agents:
            continue
        seen.add(t.agent)
        t.tools = [x for x in t.tools if x in AGENT_TOOLS[t.agent]] or list(AGENT_TOOLS[t.agent])
        t.focus_columns = [c for c in t.focus_columns if c in columns]
        if t.column_roles:
            for field in ("revenue_column", "expense_column", "profit_column", "date_column"):
                if getattr(t.column_roles, field) not in columns:
                    setattr(t.column_roles, field, None)
        if t.agent != "financial_analyst":
            t.column_roles = None
        tasks.append(t)
    # A selected analyst with no task gets a task with its full toolset.
    from app.schemas.agents import AgentTask
    for agent in ("data_analyst", "financial_analyst"):
        if agent in p.selected_agents and agent not in seen:
            tasks.append(AgentTask(agent=agent, instructions=p.objective_interpretation, tools=list(AGENT_TOOLS[agent])))
    p.tasks = tasks
    p.selected_agents = list(dict.fromkeys(p.selected_agents))
    if not any(a in p.selected_agents for a in ("data_analyst", "financial_analyst")):
        raise ValueError("Supervisor selected no analysis agents; cannot proceed without analysis.")
    return p


REVIEW_SYSTEM = (
    "You are the Supervisor reviewing your analysts' work. Approve if the findings address the user objective "
    "with specific, evidence-backed numbers. Request a revision ONLY if a finding set is clearly insufficient "
    "(vague, missing a key part of the objective, or ignoring available computed metrics). When requesting "
    "a revision, name the agent, explain what is missing, and optionally add approved tools or columns."
)


def review(objective: str, plan_dict: dict, results: dict, revision_allowed: bool) -> SupervisorReview:
    summary = {a: {"tools_run": r["tools_run"], "findings": r["findings"]} for a, r in results.items()}
    user = (
        f"User objective: {objective}\nYour plan: {compact(plan_dict.get('tasks'), 2500)}\n"
        f"Analyst outputs: {compact(summary, 7000)}\n"
        + ("" if revision_allowed else "A revision was already performed; you must approve or note gaps, no more revisions.")
    )
    r = structured_call(SupervisorReview, REVIEW_SYSTEM, user)
    valid = set(results)
    r.revisions = [x for x in r.revisions if x.agent in valid]
    for x in r.revisions:
        x.additional_tools = [t for t in x.additional_tools if t in AGENT_TOOLS[x.agent]]
    if r.approved or not revision_allowed or not r.revisions:
        # Nothing actionable left to revise (or the single revision cycle is used up).
        r.revisions = []
    return r


FINAL_SYSTEM = (
    "You are the Supervisor performing the final review and writing the consolidated business intelligence "
    "report. Combine the analyst findings and strategist output into an executive report. KPI values must be "
    "copied from computed metrics (format numbers readably, e.g. $1.23M, 12.4%). Do not include financial "
    "insights if no financial analysis was performed. " + GROUNDING_RULES
)


def final_review(objective: str, dataset_overview: dict, results: dict, strategy: dict | None) -> FinalReport:
    analyst = {a: {"metrics": r["metrics"], "findings": r["findings"]} for a, r in results.items()}
    user = (
        f"User objective: {objective}\nDataset overview: {compact(dataset_overview, 1500)}\n"
        f"Analyst outputs: {compact(analyst, 8000)}\n"
        f"Strategist output: {compact(strategy, 3000) if strategy else 'not run (not selected by supervisor)'}"
    )
    return structured_call(FinalReport, FINAL_SYSTEM, user)
