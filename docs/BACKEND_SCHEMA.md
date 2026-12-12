# BizIntel AI — Backend Database Schema

| | |
|---|---|
| **Document** | Database schema reference |
| **Database** | PostgreSQL (Neon, PostgreSQL 18), schema `public` |
| **Sources verified** | `backend/app/models/models.py` (SQLAlchemy), `backend/sql/schema.sql`, and the live database catalog (`information_schema`, `pg_constraint`, `pg_indexes`) — all three match |
| **Related** | [Technical Requirements §7](TECHNICAL_REQUIREMENTS.md#7-database-requirements) · [Low-Level Design §5](LOW_LEVEL_DESIGN.md#5-sqlalchemy-models) |

---

## 1. Overview

The database stores dataset **metadata** (not raw rows), each analysis run, every agent execution step, the findings each step produced, and the final report. There are five tables, five sequences (`<table>_id_seq`), no views, no triggers and no extensions beyond `plpgsql`.

| Table | Responsibility |
|---|---|
| `datasets` | One row per uploaded CSV: file name, column metadata, row count. |
| `analyses` | One row per analysis request: objective, lifecycle status, Supervisor plan. `id` is the analysis number shown in the UI. |
| `agent_runs` | One row per execution step of any agent (Supervisor planning/review/final review, analysts, strategist), including revision attempts. |
| `findings` | Structured findings produced by an agent run and their review status. |
| `reports` | The consolidated, approved report for an analysis (at most one). |

Raw CSV data is held only in the backend process memory (`services/dataset_store.py`) and is not persisted.

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    datasets ||--o{ analyses : "analyzed by"
    analyses ||--o{ agent_runs : "records steps"
    agent_runs ||--o{ findings : "produces"
    analyses ||--o| reports : "results in"

    datasets {
        int id PK
        varchar filename "VARCHAR(255) NOT NULL"
        jsonb columns "NOT NULL"
        int row_count "NOT NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }
    analyses {
        int id PK
        int dataset_id FK "NOT NULL, indexed"
        text objective "NOT NULL"
        varchar status "VARCHAR(32) NOT NULL DEFAULT pending"
        jsonb supervisor_plan "NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }
    agent_runs {
        int id PK
        int analysis_id FK "NOT NULL, indexed"
        varchar agent_name "VARCHAR(64) NOT NULL"
        varchar status "VARCHAR(32) NOT NULL DEFAULT running"
        jsonb assigned_task "NULL"
        jsonb result "NULL"
        timestamptz started_at "NOT NULL DEFAULT now()"
        timestamptz completed_at "NULL"
    }
    findings {
        int id PK
        int agent_run_id FK "NOT NULL, indexed"
        jsonb findings "NOT NULL"
        varchar review_status "VARCHAR(32) NOT NULL DEFAULT pending"
    }
    reports {
        int id PK
        int analysis_id FK "UNIQUE, NOT NULL"
        text report_content "NOT NULL, JSON document"
        jsonb charts_data "NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }
```

**Text view** (readable in any Markdown viewer):

```text
datasets   1 ----< many  analyses     (analyses.dataset_id)
analyses   1 ----< many  agent_runs   (agent_runs.analysis_id)
agent_runs 1 ----< many  findings     (findings.agent_run_id)
analyses   1 ----- 0..1  reports      (reports.analysis_id, UNIQUE)

All foreign keys: NOT NULL, ON DELETE CASCADE
```

### 2.1 Relationships explained

| Relationship | Cardinality | Enforced by | Notes |
|---|---|---|---|
| `datasets` → `analyses` | one-to-many (a dataset has 0..n analyses; an analysis has exactly 1 dataset) | `analyses.dataset_id NOT NULL REFERENCES datasets(id) ON DELETE CASCADE` | "Run again" creates a new analysis on the same dataset, so a dataset can have many analyses. |
| `analyses` → `agent_runs` | one-to-many (0..n) | `agent_runs.analysis_id NOT NULL REFERENCES analyses(id) ON DELETE CASCADE` | A typical run has 5–9 rows (planning, workers, review(s), strategist, final review). |
| `agent_runs` → `findings` | one-to-many at schema level (0..n) | `findings.agent_run_id NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE` | In practice the application writes **at most one** findings row per run (worker and strategist runs only; Supervisor runs write none). |
| `analyses` → `reports` | one-to-zero-or-one | `reports.analysis_id NOT NULL UNIQUE REFERENCES analyses(id) ON DELETE CASCADE` | A report exists only after a successful run (`generate_report`). |

There are no many-to-many relationships. `findings` reaches its analysis only through `agent_runs` (no direct foreign key to `analyses`).

## 3. Tables

### 3.1 `datasets`

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| `id` | `integer` | NO | `nextval('datasets_id_seq')` | Primary key |
| `filename` | `varchar(255)` | NO | — | Original upload file name |
| `columns` | `jsonb` | NO | — | Column metadata document (see §5.1) |
| `row_count` | `integer` | NO | — | Rows after parsing |
| `created_at` | `timestamptz` | NO | `now()` | Upload time |

Constraints: `datasets_pkey PRIMARY KEY (id)`.

### 3.2 `analyses`

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| `id` | `integer` | NO | `nextval('analyses_id_seq')` | Primary key and user-facing analysis number (`#1`, `#2`, …) |
| `dataset_id` | `integer` | NO | — | FK → `datasets.id` |
| `objective` | `text` | NO | — | User's business question (API enforces 5–2,000 chars) |
| `status` | `varchar(32)` | NO | `'pending'` | Lifecycle status (see §6) |
| `supervisor_plan` | `jsonb` | YES | — | Supervisor plan; on failure also holds `error` (see §5.2) |
| `created_at` | `timestamptz` | NO | `now()` | Creation time; used for ordering in the UI |

Constraints: `analyses_pkey PRIMARY KEY (id)`, `analyses_dataset_id_fkey FOREIGN KEY (dataset_id) REFERENCES datasets(id) ON DELETE CASCADE`.

### 3.3 `agent_runs`

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| `id` | `integer` | NO | `nextval('agent_runs_id_seq')` | Primary key |
| `analysis_id` | `integer` | NO | — | FK → `analyses.id` |
| `agent_name` | `varchar(64)` | NO | — | `supervisor`, `data_analyst`, `financial_analyst`, `business_strategist` |
| `status` | `varchar(32)` | NO | `'running'` | `running`, `completed`, `failed` |
| `assigned_task` | `jsonb` | YES | — | Input given to the step (see §5.3) |
| `result` | `jsonb` | YES | — | Output of the step, or `{"error": …}` (see §5.4) |
| `started_at` | `timestamptz` | NO | `now()` | Step start |
| `completed_at` | `timestamptz` | YES | — | Step end (null while running) |

Constraints: `agent_runs_pkey PRIMARY KEY (id)`, `agent_runs_analysis_id_fkey FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE CASCADE`.

### 3.4 `findings`

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| `id` | `integer` | NO | `nextval('findings_id_seq')` | Primary key |
| `agent_run_id` | `integer` | NO | — | FK → `agent_runs.id` |
| `findings` | `jsonb` | NO | — | Worker findings or strategy output (see §5.5) |
| `review_status` | `varchar(32)` | NO | `'pending'` | `pending`, `approved`, `revision_requested`, `approved_with_notes` |

Constraints: `findings_pkey PRIMARY KEY (id)`, `findings_agent_run_id_fkey FOREIGN KEY (agent_run_id) REFERENCES agent_runs(id) ON DELETE CASCADE`.

### 3.5 `reports`

| Column | Type | Null | Default | Description |
|---|---|---|---|---|
| `id` | `integer` | NO | `nextval('reports_id_seq')` | Primary key |
| `analysis_id` | `integer` | NO | — | FK → `analyses.id`, unique |
| `report_content` | `text` | NO | — | Serialized JSON report document (see §5.6) |
| `charts_data` | `jsonb` | YES | — | Array of chart specifications (see §5.7) |
| `created_at` | `timestamptz` | NO | `now()` | Report creation time |

Constraints: `reports_pkey PRIMARY KEY (id)`, `reports_analysis_id_key UNIQUE (analysis_id)`, `reports_analysis_id_fkey FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE CASCADE`.

> `report_content` is `TEXT`, not `JSONB`. The API parses it with `json.loads` before returning it.

## 4. Keys, indexes and cascade behavior

### 4.1 Indexes

| Index | Table | Definition |
|---|---|---|
| `datasets_pkey` | datasets | unique btree (`id`) |
| `analyses_pkey` | analyses | unique btree (`id`) |
| `ix_analyses_dataset_id` | analyses | btree (`dataset_id`) |
| `agent_runs_pkey` | agent_runs | unique btree (`id`) |
| `ix_agent_runs_analysis_id` | agent_runs | btree (`analysis_id`) |
| `findings_pkey` | findings | unique btree (`id`) |
| `ix_findings_agent_run_id` | findings | btree (`agent_run_id`) |
| `reports_pkey` | reports | unique btree (`id`) |
| `reports_analysis_id_key` | reports | unique btree (`analysis_id`) |

There is no index on `analyses.created_at` or `analyses.status`; list queries are bounded (`LIMIT 100`) and the dataset is small.

### 4.2 Cascade behavior

```mermaid
flowchart LR
    D["DELETE datasets row"] --> A["analyses rows deleted"]
    A --> R["agent_runs rows deleted"]
    A --> P["reports row deleted"]
    R --> F["findings rows deleted"]
```

**Text view** (readable in any Markdown viewer):

```text
DELETE a datasets row
  -> deletes its analyses
       -> deletes their agent_runs -> deletes their findings
       -> deletes their report
```

All foreign keys are `ON DELETE CASCADE` with the default `ON UPDATE NO ACTION`; changing a parent key requires re-pointing children explicitly. The application itself never deletes rows; deletions happen only through manual database maintenance.

### 4.3 Sequences

Each `id` is backed by a sequence. Sequence values are never reused, so deleted analysis numbers are not reassigned, and a failed insert can leave a gap.

## 5. JSON / JSONB fields

### 5.1 `datasets.columns`

Produced by `csv_service.extract_metadata()`.

```json
{
  "columns": [
    {"name": "Sales", "kind": "numeric", "dtype": "float64", "missing": 0, "unique": 990,
     "min": 10.67, "max": 1042.65, "mean": 322.97},
    {"name": "Date", "kind": "date", "dtype": "datetime64[ns]", "missing": 0, "unique": 89,
     "min": "2019-01-01", "max": "2019-03-30"},
    {"name": "Branch", "kind": "categorical", "dtype": "object", "missing": 0, "unique": 3,
     "top_values": ["A", "B", "C"]}
  ],
  "row_count": 1000,
  "column_count": 17
}
```

`kind` ∈ `numeric | date | categorical | text`. `min/max/mean` appear for numeric columns, `min/max` (ISO dates) for date columns, `top_values` (up to 5) for categorical columns. Example values are illustrative.

### 5.2 `analyses.supervisor_plan`

The `SupervisorPlan` model after validation (`supervisor.sanitize_plan`):

| Key | Type | Meaning |
|---|---|---|
| `dataset_type` | string | e.g. "sales transactions" |
| `objective_interpretation` | string | Restated objective |
| `reasoning` | string | Why agents were (not) selected |
| `selected_agents` | string[] | Subset of `data_analyst`, `financial_analyst`, `business_strategist` |
| `tasks` | AgentTask[] | One per selected analyst: `agent`, `instructions`, `tools`, `focus_columns`, `column_roles` (Financial Analyst only: `revenue_column`, `expense_column`, `profit_column`, `date_column`, `dataset_is_expense_ledger`) |
| `strategist_brief` | string \| null | Focus for the strategist |
| `error` | string | Present only when the analysis failed: `"<ExceptionType>: <message>"` |

### 5.3 `agent_runs.assigned_task`

| Agent / stage | Shape |
|---|---|
| Supervisor planning | `{"stage": "planning", "objective": …}` |
| Supervisor review | `{"stage": "review", "revision_allowed": bool, "reviewing": [agent…]}` |
| Supervisor final review | `{"stage": "final_review"}` |
| Analysts | the plan task plus `{"revision": bool, "feedback": string \| null}` |
| Business Strategist | `{"instructions": strategist_brief, "inputs_from": [agent…]}` |

### 5.4 `agent_runs.result`

| Agent / stage | Shape |
|---|---|
| Supervisor planning | `{"decision": "plan_created", …SupervisorPlan}` |
| Supervisor review | `{"decision": "approved" \| "revision_requested", "approved", "assessment", "revisions": [{agent, feedback, additional_tools, focus_columns}]}` |
| Supervisor final review | `{"decision": "report_approved" \| "approved_with_notes", "approved", "notes"}` |
| Analysts | `{"agent", "tools_run", "tool_errors", "metrics" (per-tool results), "findings" (WorkerFindings), "chart_count"}` (charts are stripped) |
| Business Strategist | `StrategyOutput` (+ `linked_findings_verified` per recommendation) |
| Any failed step | `{"error": "<message>"}` with `status = 'failed'` |

### 5.5 `findings.findings`

- Analyst runs: `WorkerFindings` — `{"summary", "findings": [{title, detail, evidence[], severity}], "limitations": []}`; `severity` ∈ `info | positive | warning | critical`.
- Strategist runs: `StrategyOutput` — `{"opportunities": Finding[], "risks": Finding[], "recommendations": [{title, action, rationale, supporting_findings[], linked_findings_verified[], priority, expected_impact}]}`.

### 5.6 `reports.report_content` (JSON text)

`FinalReport` fields (`approved`, `title`, `executive_summary`, `kpis[{label, value, context}]`, `key_trends[]`, `data_quality_notes[]`, `financial_insights[]`, `final_review_notes`) merged with:

| Key | Source |
|---|---|
| `objective` | analysis objective |
| `dataset_type` | Supervisor plan |
| `dataset_overview` | `{filename, rows, columns, column_types{kind: count}, missing_cells, date_range}` |
| `data_quality` | Data Analyst metrics: `{missing_values, duplicates, outliers}` (null if not run) |
| `financial_metrics` | Financial Analyst `financial_metrics` result (null if not run) |
| `agent_findings` | `{agent: WorkerFindings}` for each analyst that ran |
| `strategy` | `StrategyOutput` or null |
| `agents_used` | `selected_agents` |
| `revisions` | number of revision cycles (0 or 1) |

### 5.7 `reports.charts_data`

Array of chart specs built by the Pandas tools, de-duplicated by `id`, Financial Analyst charts first:

```json
[{"id": "seg_Branch", "title": "Revenue by Branch", "type": "bar", "xKey": "segment",
  "series": [{"key": "revenue", "label": "Revenue"}],
  "data": [{"segment": "Giza", "revenue": 110568.71, "share_pct": 34.24}],
  "agent": "financial_analyst"}]
```

## 6. Status values (application-level, not DB constraints)

| Column | Values | Written by |
|---|---|---|
| `analyses.status` | `pending` → `inspecting` → `planning` → `analyzing` → `reviewing` → (`analyzing` → `reviewing` on revision) → `strategizing` → `finalizing` → `completed`; or `failed` at any point | `routes.create_analysis`, `run_log.set_status`, `workflow.run_analysis` |
| `agent_runs.status` | `running`, `completed`, `failed` | `run_log.start_run` / `finish_run` |
| `findings.review_status` | `pending`, `approved`, `revision_requested`, `approved_with_notes` | `run_log.finish_run` / `set_review_status` |

None of these values are enforced by `CHECK` constraints; only `NOT NULL` and defaults apply.

## 7. Important constraints and notes

- One report per analysis (`UNIQUE (analysis_id)`).
- Every child row requires its parent (`NOT NULL` FKs).
- Timestamps are timezone-aware (`timestamptz`); the ORM also sets UTC defaults in Python.
- Schema changes are applied manually from `backend/sql/schema.sql`; there is no migration framework. Keep the SQL file, the ORM models and this document in sync.
