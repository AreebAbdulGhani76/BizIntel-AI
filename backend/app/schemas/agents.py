"""Pydantic structured-output schemas used by the LLM agents."""
from typing import Literal

from pydantic import BaseModel, Field

WorkerName = Literal["data_analyst", "financial_analyst"]
AgentName = Literal["data_analyst", "financial_analyst", "business_strategist"]

DataTool = Literal["profile_dataset", "missing_values", "duplicates", "numeric_summary",
                   "categorical_distributions", "outlier_detection", "trend_analysis"]
FinTool = Literal["financial_metrics", "financial_trends", "financial_anomalies", "segment_performance"]


class FinancialColumnRoles(BaseModel):
    revenue_column: str | None = Field(None, description="Exact column holding revenue/sales amounts, if any")
    expense_column: str | None = Field(None, description="Exact column holding costs/expenses, if any")
    profit_column: str | None = Field(None, description="Exact column holding profit, if any")
    date_column: str | None = Field(None, description="Exact date column for time trends, if any")
    dataset_is_expense_ledger: bool = Field(False, description="True if the dataset only records expenses/spend")


class AgentTask(BaseModel):
    agent: AgentName
    instructions: str = Field(description="What this agent must investigate, tied to the user objective")
    tools: list[str] = Field(description="Tool names to run, chosen only from this agent's approved tools")
    focus_columns: list[str] = Field(default_factory=list, description="Exact column names most relevant to the task")
    column_roles: FinancialColumnRoles | None = Field(None, description="Only for financial_analyst")


class SupervisorPlan(BaseModel):
    dataset_type: str = Field(description="Short label e.g. 'sales transactions', 'customer records', 'expense ledger'")
    objective_interpretation: str = Field(description="One or two sentences restating what the user needs")
    reasoning: str = Field(description="Why these agents were selected and others were not")
    selected_agents: list[AgentName] = Field(description="Only the agents that are actually needed")
    tasks: list[AgentTask] = Field(description="One task per selected analyst (data_analyst / financial_analyst); the strategist is briefed via strategist_brief")
    strategist_brief: str | None = Field(None, description="Focus for business_strategist if selected")


class Finding(BaseModel):
    title: str
    detail: str = Field(description="Explanation citing exact computed numbers")
    evidence: list[str] = Field(description="The specific computed metrics supporting this, e.g. 'total_revenue=1,234,000'")
    severity: Literal["info", "positive", "warning", "critical"] = "info"


class WorkerFindings(BaseModel):
    summary: str
    findings: list[Finding]
    limitations: list[str] = Field(default_factory=list, description="Analyses that could not be performed and why")


class RevisionRequest(BaseModel):
    agent: WorkerName
    feedback: str = Field(description="What was insufficient and what to do differently")
    additional_tools: list[str] = Field(default_factory=list)
    focus_columns: list[str] = Field(default_factory=list)


class SupervisorReview(BaseModel):
    approved: bool = Field(description="True if the findings sufficiently answer the objective")
    assessment: str = Field(description="Review reasoning")
    revisions: list[RevisionRequest] = Field(default_factory=list, description="Only when approved is false")


class Recommendation(BaseModel):
    title: str
    action: str
    rationale: str
    supporting_findings: list[str] = Field(description="Titles of the analyst findings this is based on")
    priority: Literal["high", "medium", "low"]
    expected_impact: str


class StrategyOutput(BaseModel):
    opportunities: list[Finding]
    risks: list[Finding]
    recommendations: list[Recommendation]


class KPI(BaseModel):
    label: str
    value: str = Field(description="Formatted value copied from computed metrics, never estimated")
    context: str | None = None


class FinalReport(BaseModel):
    approved: bool
    title: str
    executive_summary: str
    kpis: list[KPI] = Field(description="4-8 headline KPIs taken directly from computed metrics")
    key_trends: list[str]
    data_quality_notes: list[str]
    financial_insights: list[str] = Field(default_factory=list, description="Empty if no financial analysis ran")
    final_review_notes: str
