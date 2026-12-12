from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class DatasetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    filename: str
    columns: dict
    row_count: int
    created_at: datetime
    in_memory: bool = True


class DatasetUploadOut(DatasetOut):
    preview: list[dict[str, Any]]


class AnalysisCreate(BaseModel):
    dataset_id: int
    objective: str = Field(min_length=5, max_length=2000)


class AnalysisCreated(BaseModel):
    analysis_id: int
    status: str


class AgentRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    agent_name: str
    status: str
    assigned_task: dict | None
    result: dict | None
    started_at: datetime
    completed_at: datetime | None
    findings: list[dict] = []


class AnalysisOut(BaseModel):
    id: int
    dataset_id: int
    dataset_filename: str | None
    objective: str
    status: str
    supervisor_plan: dict | None
    created_at: datetime
    agents: list[AgentRunOut] = []
    has_report: bool = False


class ReportOut(BaseModel):
    analysis_id: int
    report: dict
    charts: list[dict]
    created_at: datetime
