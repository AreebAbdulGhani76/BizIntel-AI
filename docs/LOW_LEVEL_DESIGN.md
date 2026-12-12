# BizIntel AI — Low-Level Design

| | |
|---|---|
| **Document** | Low-Level Design (LLD) |
| **Applies to** | Current implementation |
| **Related** | [High-Level Design](HIGH_LEVEL_DESIGN.md) · [Backend Schema](BACKEND_SCHEMA.md) · [Technical Requirements](TECHNICAL_REQUIREMENTS.md) · [UI/UX Brief](UI_UX_BRIEF.md) |

---

## 1. Repository layout

```
BizIntel_AI/
├── backend/
│   ├── main.py                 FastAPI app, CORS, "/" redirect, /api/health
│   ├── requirements.txt
│   ├── sql/schema.sql          Manual DDL (no migration tool)
│   ├── tests/                  test_analysis_tools.py, test_graph_routing.py, test_llm_fallback.py
│   └── app/
│       ├── api/routes.py       /api router
│       ├── core/config.py      Settings (pydantic-settings)
│       ├── core/llm.py         Groq client, structured_call, retries, fallback
│       ├── database/session.py Engine, SessionLocal, Base, get_db, session_scope
│       ├── models/models.py    SQLAlchemy ORM
│       ├── schemas/api.py      HTTP request/response models
│       ├── schemas/agents.py   LLM structured-output models
│       ├── agents/             common.py, supervisor.py, workers.py, strategist.py
│       ├── graph/workflow.py   LangGraph state, nodes, routing, run_analysis
│       └── services/           csv_service, dataset_store, analysis_tools, run_log, pdf_report
├── frontend/
│   ├── public/samples/         sales_2025.csv, customers.csv, expenses_2025.csv
│   └── src/
│       ├── app/                layout, page (Overview), new/, activity/, reports/
│       ├── components/         app-shell, kit/, orchestration*, findings, chart-card, ui/
│       └── lib/api.ts          API client and types
├── docs/                       This documentation set and sample data
└── .env.example                Environment template
```

## 2. Backend module structure

```mermaid
flowchart TB
    main[main.py] --> routes[api/routes.py]
    routes --> schemas_api[schemas/api.py]
    routes --> csv[services/csv_service.py]
    routes --> store[services/dataset_store.py]
    routes --> wf[graph/workflow.py]
    routes --> pdf[services/pdf_report.py]
    routes --> models[models/models.py]
    wf --> sup[agents/supervisor.py]
    wf --> wrk[agents/workers.py]
    wf --> strat[agents/strategist.py]
    wf --> runlog[services/run_log.py]
    wf --> store
    sup & wrk & strat --> common[agents/common.py]
    sup & wrk & strat --> llm[core/llm.py]
    sup & wrk & strat --> schemas_ag[schemas/agents.py]
    wrk --> tools[services/analysis_tools.py]
    sup --> tools
    runlog --> session[database/session.py]
    models --> session
    llm --> config[core/config.py]
    session --> config
```

**Text view** (readable in any Markdown viewer):

```text
main.py      -> api/routes.py
routes.py    -> schemas/api.py, services/csv_service.py, services/dataset_store.py,
                graph/workflow.py, services/pdf_report.py, models/models.py
workflow.py  -> agents/supervisor.py, agents/workers.py, agents/strategist.py,
                services/run_log.py, services/dataset_store.py
supervisor.py, workers.py, strategist.py
             -> agents/common.py, core/llm.py, schemas/agents.py
workers.py, supervisor.py -> services/analysis_tools.py
run_log.py, models.py     -> database/session.py
llm.py, session.py        -> core/config.py
```

### 2.1 Configuration (`core/config.py`)

| Setting (env var) | Default | Notes |
|---|---|---|
| `DATABASE_URL` | — (required) | `postgresql://`/`postgres://` is rewritten to `postgresql+psycopg://` |
| `LLM_PROVIDER` | `groq` | Only `groq` is supported |
| `GROQ_API_KEY` | empty | Required for analyses |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Primary model |
| `GROQ_FALLBACK_MODEL` | `openai/gpt-oss-20b` | Empty disables fallback |
| `LLM_TEMPERATURE` | `0.1` | |
| `MAX_UPLOAD_MB` / `MAX_ROWS` / `MAX_COLUMNS` | `10` / `200000` / `200` | Upload limits |
| `DATASET_CACHE_SIZE` | `20` | LRU size of the in-memory store |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated; set to the frontend origin in `.env` |
| `FRONTEND_URL` | `http://localhost:3010` | Target of `GET /` |

Settings are loaded from `.env` and `../.env` and cached with `lru_cache`.

## 3. Frontend module structure

| Module | Exports / purpose |
|---|---|
| `app/layout.tsx` | Root layout, Geist fonts, wraps pages in `AppShell` |
| `app/page.tsx` | Overview: `KpiCard`, `Sparkline`, `RecentAnalyses` (`latestTwo`), `RowMenu`, `LatestInsights`, `BreakdownChart` |
| `app/new/page.tsx` | Upload (drag-drop, samples), objective (5–2,000 chars), start → `router.push('/activity?id=…')` |
| `app/activity/page.tsx` | Selector (`oldestFirst`), polling, `ContextPanel`, `RunAgain`, `AgentCard`, `SupervisorTimeline`, `ExecutionLog` |
| `app/reports/page.tsx` | Selector of analyses with reports, Refresh, summary vs `?view=full` detailed tabs |
| `app/reports/report-summary.tsx` | `ReportSummary`, `ReportActions` (View Full Report, Download PDF) |
| `components/app-shell.tsx` | Sidebar (`lg`) / top bar navigation |
| `components/orchestration.tsx` | 2D `Pipeline`, `runsOf`, `agentState`, `durationOf`, `nowMessage`, `useElapsed` |
| `components/orchestration-3d/orchestration-graph.ts` | Pure graph derivation from an `Analysis` (nodes, edges, states, replay window) |
| `components/orchestration-3d/Orchestration3D.tsx` | R3F scene (nodes, pipes, particles, OrbitControls) |
| `components/orchestration-3d/orchestration-flow.tsx` | Wrapper: 3D/2D toggle, WebGL and reduced-motion detection, replay, details panel |
| `components/kit/*`, `components/ui/*` | Design-system primitives |
| `lib/api.ts` | `API_URL`, `api.*` methods, TypeScript types, `ACTIVE_STATUSES`, `isActive`, `AGENT_LABELS`, `AGENT_ROLES`, `friendlyError`, formatters |

`api` methods: `health`, `stats`, `datasets`, `analyses`, `analysis(id)`, `report(id)`, `upload(file)`, `startAnalysis(dataset_id, objective)`. The PDF is fetched directly in `ReportActions` (`fetch(`${API_URL}/api/analyses/${id}/report.pdf`)` → Blob → temporary `<a download>`).

## 4. API endpoint specifications

All business routes are under `/api` (`app/api/routes.py`). Bodies are JSON unless noted. Errors use FastAPI's shape `{"detail": "<message>"}`, or a list of validation errors for 422.

### 4.1 `GET /api/health`

Response `200`:

```json
{"status": "ok", "database": true, "database_error": null, "llm_configured": true, "llm_model": "openai/gpt-oss-120b"}
```

The database check runs `SELECT 1 FROM analyses LIMIT 1`. On failure, `database` is `false` and `database_error` holds the first line of the error.

### 4.2 `POST /api/datasets/upload`

- Request: `multipart/form-data`, field `file`.
- The server reads at most `MAX_UPLOAD_MB` MB + 1 byte, then runs `parse_csv` → `extract_metadata` → INSERT `datasets` → `dataset_store.put`.

| Status | When |
|---|---|
| 200 | `DatasetUploadOut` |
| 400 | `Only .csv files are accepted.` · `The file is empty.` · `File exceeds the N MB limit.` · `File appears to be binary, not CSV.` · `Could not decode file.` · `Could not parse CSV: …` · `CSV must have a header row and at least one data row.` · `CSV exceeds the N row limit.` · `CSV exceeds the N column limit.` · `CSV contains duplicate column names.` |
| 422 | Missing `file` field |

`DatasetUploadOut`:

| Field | Type |
|---|---|
| `id` | int |
| `filename` | str |
| `columns` | dict: `{columns: ColumnMeta[], row_count, column_count}` ([schema §5.1](BACKEND_SCHEMA.md#51-datasetscolumns)) |
| `row_count` | int |
| `created_at` | datetime |
| `in_memory` | bool (always `true` here) |
| `preview` | list of up to 10 row objects (dates formatted `YYYY-MM-DD`) |

### 4.3 `GET /api/datasets`

`200`: `DatasetOut[]` (same fields as above without `preview`), ordered by `id` descending. `in_memory` reflects `dataset_store.has(id)`.

### 4.4 `POST /api/analyses`

Request `AnalysisCreate`:

```json
{"dataset_id": 2, "objective": "Analyze department attrition and recommend retention actions"}
```

| Field | Constraint |
|---|---|
| `dataset_id` | int, required |
| `objective` | str, 5–2,000 characters (stored trimmed) |

| Status | Body / detail |
|---|---|
| 202 | `{"analysis_id": 3, "status": "pending"}` |
| 404 | `Dataset not found.` |
| 409 | `Dataset is not in memory (backend restarted). Please re-upload the CSV.` |
| 422 | Body validation failure |

Side effects: INSERT `analyses` (status `pending`) and commit, then start a daemon thread `run_analysis(analysis_id, dataset_id, filename, objective)`.

### 4.5 `GET /api/analyses`

`200`: `AnalysisOut[]`, newest 100 by `id` desc, with `agents: []` (not loaded).

`AnalysisOut`:

| Field | Type |
|---|---|
| `id` | int |
| `dataset_id` | int |
| `dataset_filename` | str \| null |
| `objective` | str |
| `status` | str ([schema §6](BACKEND_SCHEMA.md#6-status-values-application-level-not-db-constraints)) |
| `supervisor_plan` | dict \| null |
| `created_at` | datetime |
| `agents` | `AgentRunOut[]` |
| `has_report` | bool |

### 4.6 `GET /api/analyses/{analysis_id}`

`200`: `AnalysisOut` with `agents` populated (eager-loaded runs and their findings, in insertion order). `404`: `Analysis not found.`

`AgentRunOut`:

| Field | Type |
|---|---|
| `id` | int |
| `agent_name` | str |
| `status` | str |
| `assigned_task` | dict \| null |
| `result` | dict \| null |
| `started_at` | datetime |
| `completed_at` | datetime \| null |
| `findings` | `[{id, review_status, findings}]` |

### 4.7 `GET /api/analyses/{analysis_id}/agents`

`200`: `AgentRunOut[]` for the analysis. `404`: `Analysis not found.`

### 4.8 `GET /api/analyses/{analysis_id}/report`

`200`: `ReportOut`:

```json
{"analysis_id": 1, "report": {"title": "…", "executive_summary": "…", "kpis": [], "…": "…"},
 "charts": [{"id": "…", "type": "bar", "xKey": "…", "series": [], "data": [], "agent": "…"}],
 "created_at": "2026-…"}
```

`report` is `json.loads(reports.report_content)` ([schema §5.6](BACKEND_SCHEMA.md#56-reportsreport_content-json-text)). `charts` is `charts_data` or `[]`. `404`: `Report not available yet.`

### 4.9 `GET /api/analyses/{analysis_id}/report.pdf`

`200`: binary `application/pdf` with headers:

```
Content-Disposition: attachment; filename="bizintel-report-{analysis_id}.pdf"
Cache-Control: no-store
```

`404`: `Report not available yet.` ReportLab is imported lazily inside the route.

### 4.10 `GET /api/stats`

`200`: `{"datasets": int, "analyses": int, "completed": int, "failed": int}` (row counts).

### 4.11 `GET /`

`307` redirect to `FRONTEND_URL` (excluded from the OpenAPI schema).

## 5. SQLAlchemy models

`app/models/models.py` uses SQLAlchemy 2.0 typed mappings. `utcnow()` provides Python-side UTC defaults.

| Model | Table | Relationships |
|---|---|---|
| `Dataset` | `datasets` | `analyses` (one-to-many) |
| `Analysis` | `analyses` | `dataset` (many-to-one), `agent_runs` (one-to-many, ordered by id), `report` (one-to-one) |
| `AgentRun` | `agent_runs` | `analysis`, `findings` (one-to-many) |
| `Finding` | `findings` | `agent_run` |
| `Report` | `reports` | `analysis` |

Column definitions, constraints and indexes are in [Backend Schema §3–§4](BACKEND_SCHEMA.md#3-tables). Queries use `select()` with `selectinload` for eager loading (`_load_analysis` loads runs → findings, dataset and report).

### 5.1 Session and transaction management

| Mechanism | Used by | Behavior |
|---|---|---|
| `get_db()` (FastAPI dependency) | Route handlers | One session per request; handlers commit explicitly; the session is closed in `finally` |
| `session_scope()` (context manager) | `run_log`, `generate_report`, `run_analysis` failure handler | New session; commit on success, rollback on exception, always close |

Each persisted workflow step (status change, run start, run finish with findings, review-status update, report insert) is its **own short transaction**. This keeps progress visible to polling clients immediately. A failure in one step does not roll back earlier steps; partial execution history stays visible by design.

Engine: `pool_pre_ping=True`, `pool_size=5`, `max_overflow=5`, `connect_args={"prepare_threshold": None}` (PgBouncer-safe), and `sslmode=require` added automatically for Neon/Supabase hosts.

## 6. Pydantic schemas

### 6.1 HTTP (`schemas/api.py`)

`DatasetOut`, `DatasetUploadOut`, `AnalysisCreate`, `AnalysisCreated`, `AgentRunOut`, `AnalysisOut`, `ReportOut`; fields as in §4.

### 6.2 LLM structured output (`schemas/agents.py`)

| Model | Fields |
|---|---|
| `FinancialColumnRoles` | `revenue_column`, `expense_column`, `profit_column`, `date_column` (str \| null), `dataset_is_expense_ledger` (bool) |
| `AgentTask` | `agent` (`data_analyst` \| `financial_analyst` \| `business_strategist`), `instructions`, `tools[]`, `focus_columns[]`, `column_roles?` |
| `SupervisorPlan` | `dataset_type`, `objective_interpretation`, `reasoning`, `selected_agents[]`, `tasks[]`, `strategist_brief?` |
| `Finding` | `title`, `detail`, `evidence[]`, `severity` (`info` \| `positive` \| `warning` \| `critical`) |
| `WorkerFindings` | `summary`, `findings[]`, `limitations[]` |
| `RevisionRequest` | `agent` (analyst only), `feedback`, `additional_tools[]`, `focus_columns[]` |
| `SupervisorReview` | `approved`, `assessment`, `revisions[]` |
| `Recommendation` | `title`, `action`, `rationale`, `supporting_findings[]`, `priority` (`high` \| `medium` \| `low`), `expected_impact` |
| `StrategyOutput` | `opportunities[]`, `risks[]`, `recommendations[]` |
| `KPI` | `label`, `value`, `context?` |
| `FinalReport` | `approved`, `title`, `executive_summary`, `kpis[]`, `key_trends[]`, `data_quality_notes[]`, `financial_insights[]`, `final_review_notes` |

The counts (3–7 findings; 2–4 opportunities and risks; 3–5 recommendations; 4–8 KPIs) are requested in prompts and field descriptions. They are **not** enforced by schema length constraints.

## 7. LangGraph state and graph

### 7.1 State

```python
class GraphState(TypedDict, total=False):
    analysis_id: int
    dataset_id: int
    filename: str
    objective: str
    metadata: dict                               # extract_metadata(df)
    plan: dict                                   # SupervisorPlan.model_dump()
    results: Annotated[dict, merge_dicts]        # agent -> worker output
    finding_ids: Annotated[dict, merge_dicts]    # agent -> findings.id
    review: dict
    revision_count: int
    revision_log: Annotated[list, operator.add]
    strategy: dict | None
    final: dict

class WorkerInput(TypedDict):                    # payload of each Send
    analysis_id: int; dataset_id: int; objective: str
    task: dict; feedback: str | None; revision: bool
```

`merge_dicts` lets parallel analysts write to `results` and `finding_ids` in the same super-step. A revised analyst overwrites its own key.

### 7.2 Nodes

| Node | Status set | `agent_runs` row | Returns |
|---|---|---|---|
| `inspect_dataset` | `inspecting` | — | `metadata`, `revision_count=0`; raises if the DataFrame is missing |
| `supervisor_plan` | `planning` → `analyzing` (+ plan saved) | supervisor `{stage: planning}` | `plan` |
| `data_analyst` / `financial_analyst` | — | agent run with task + `revision`, `feedback`; findings row | `results[agent]`, `finding_ids[agent]` |
| `supervisor_review` | `reviewing` | supervisor `{stage: review}` | `review`; on revision also `revision_count+1`, `revision_log` |
| `business_strategist` | `strategizing` | strategist run; findings row | `strategy`, `finding_ids.business_strategist` |
| `final_review` | `finalizing` | supervisor `{stage: final_review}` | `final` |
| `generate_report` | `completed` | — | inserts `reports` row |

### 7.3 Edges and routing

```mermaid
flowchart TD
    START([START]) --> inspect_dataset --> supervisor_plan
    supervisor_plan -->|route_after_plan| RP{tasks?}
    RP -->|yes: Send per task| data_analyst & financial_analyst
    RP -->|no| AST{after_strategy_target}
    data_analyst --> supervisor_review
    financial_analyst --> supervisor_review
    supervisor_review -->|route_after_review| RR{revisions?}
    RR -->|yes: Send revised tasks| data_analyst & financial_analyst
    RR -->|no| AST
    AST -->|strategist selected| business_strategist --> final_review
    AST -->|otherwise| final_review
    final_review --> generate_report --> FINISH([END])
```

**Text view** (readable in any Markdown viewer):

```text
START -> inspect_dataset -> supervisor_plan
supervisor_plan --route_after_plan-->
    tasks exist: one Send(WorkerInput) per task -> data_analyst / financial_analyst
    no tasks:    after_strategy_target
data_analyst, financial_analyst -> supervisor_review
supervisor_review --route_after_review-->
    revisions: Send revised tasks -> the named analysts
    none:      after_strategy_target
after_strategy_target:
    strategist selected -> business_strategist -> final_review
    otherwise           -> final_review
final_review -> generate_report -> END
```

- `route_after_plan`: returns `Send(agent, WorkerInput(...))` for each plan task, or `after_strategy_target`. Because `sanitize_plan` guarantees at least one analyst task, the "no tasks" branch is defensive.
- `route_after_review`: for each `RevisionRequest`, it copies the original task, appends `additional_tools` and `focus_columns` (deduplicated, order-preserving), attaches `feedback`, and sends with `revision=True`. Otherwise it returns `after_strategy_target`.
- `after_strategy_target`: `"business_strategist"` if it is in `plan.selected_agents`, else `"final_review"`.
- Invocation: `GRAPH.invoke(initial_state, config={"recursion_limit": 30})`.

## 8. Supervisor planning and agent selection logic

1. **Prompt input:** an agent catalog listing the approved tool names, the objective, the file name, the row count and compacted column metadata (≤ 6,000 characters). No rows are included.
2. **LLM output:** `SupervisorPlan`. The system prompt instructs the model to select the Financial Analyst only when monetary columns exist and the Strategist only when the objective asks for strategy, recommendations or decisions.
3. **`sanitize_plan` (deterministic validation):**
   - Strategist tasks are removed from `tasks`; their instructions become `strategist_brief` if none was given.
   - Duplicate tasks and tasks for unselected agents are dropped.
   - Unknown tools are dropped. If none remain, the agent's full toolset is used.
   - Unknown `focus_columns` are dropped. Invalid `column_roles` columns become `null`. `column_roles` is kept only for the Financial Analyst.
   - A selected analyst without a task gets one, with `instructions = objective_interpretation` and the full toolset.
   - `selected_agents` is deduplicated. Agents are never added beyond those the Supervisor chose.
   - If no analyst is selected, a `ValueError` is raised and the analysis fails.

## 9. Agent execution

### 9.1 Analysts (`agents/workers.py`)

```mermaid
flowchart LR
    T[task + feedback] --> RT["run_tools(agent, df, tools, focus_columns, roles)"]
    RT --> C["compact(strip_charts(output))"]
    C --> L["structured_call(WorkerFindings)"]
    L --> O["{agent, tools_run, tool_errors, metrics, charts, findings}"]
```

**Text view** (readable in any Markdown viewer):

```text
task + feedback
 -> run_tools(agent, df, tools, focus_columns, roles)
 -> compact(strip_charts(output))
 -> structured_call(WorkerFindings)
 -> {agent, tools_run, tool_errors, metrics, charts, findings}
```

- `run_tools` executes only registry tools, defaulting to all of the agent's tools if none are valid. Each tool is wrapped in `try/except`: errors go to `errors[name]` and the run continues.
- Financial tools receive `roles`. `resolve_financial_columns` prefers Supervisor roles validated against numeric columns, then keyword matching (`REVENUE_KEYS`, `EXPENSE_KEYS`, `PROFIT_KEYS`), then derived revenue `price × quantity`, then expense-ledger `amount`.
- The stored `agent_runs.result` omits `charts` and adds `chart_count`. Charts stay in graph state for the report.

### 9.2 Business Strategist (`agents/strategist.py`)

Input: the objective, `strategist_brief`, and the compacted analyst findings (≤ 7,000 characters). Output: `StrategyOutput`. Then, for each recommendation, `linked_findings_verified` = the `supporting_findings` that exactly match real analyst finding titles.

### 9.3 Tool catalog

| Tool | Output highlights | Charts |
|---|---|---|
| `profile_dataset` | rows, columns, kinds | — |
| `missing_values` | per-column counts/percent | `missing_values` bar |
| `duplicates` | duplicate row count/percent | — |
| `numeric_summary` | stats per numeric column, strong correlations (top 10) | — |
| `categorical_distributions` | top categories | `dist_<col>` bars |
| `outlier_detection` | IQR (1.5×) counts per column | `outliers` bar |
| `trend_analysis` | resampled time series (auto day/week/month/quarter) | `trend` line |
| `financial_metrics` | totals, averages, `profit_margin_pct`, `expense_ratio_pct`, `loss_making_records`, `cannot_calculate[]`, column mapping and source | `fin_totals` bar |
| `financial_trends` | periodic sums (last 36 periods), changes, best/worst periods | `fin_trend`, `margin_trend` lines |
| `financial_anomalies` | period z-score ≥ 2 spikes/drops, ≥ 50% period change, records beyond 3σ, negative-profit records | — |
| `segment_performance` | top segments (≤ 10) per categorical column (≤ 3 columns, 2–50 unique values), share and margin | `seg_<col>` bars (≤ 2) |

## 10. Review and revision logic

```mermaid
flowchart TD
    A[supervisor_review] --> B["revision_allowed = revision_count < 1"]
    B --> C["structured_call(SupervisorReview)"]
    C --> D["drop revisions for agents that did not run;<br/>drop tools not in that agent's registry"]
    D --> E{approved OR not revision_allowed<br/>OR no revisions?}
    E -->|yes| F[revisions = empty]
    E -->|no| G[keep revisions]
    F --> H["findings.review_status = approved"]
    G --> I["revised agents: revision_requested;<br/>others: approved"]
    I --> J["revision_count += 1; append revision_log"]
    J --> K[route: re-Send revised analysts]
    H --> L[route: strategist or final_review]
```

**Text view** (readable in any Markdown viewer):

```text
1. revision_allowed = revision_count < 1
2. structured_call(SupervisorReview)
3. drop revisions for agents that did not run; drop tools outside that agent's registry
4. approved, or revision not allowed, or no revisions left?
     yes -> revisions = []
            all findings -> approved
            route to business_strategist or final_review
     no  -> keep revisions
            revised agents -> revision_requested, others -> approved
            revision_count += 1, append to revision_log
            re-Send the revised analysts
```

After a revision, the second review runs with `revision_allowed=False`. The prompt states that no more revisions are possible, and any revisions returned are discarded. The loop is therefore bounded at one revision cycle. `final_review` then sets every recorded finding to `approved` (`FinalReport.approved = true`) or `approved_with_notes`.

## 11. Final report generation

`generate_report` builds `content`:

```python
content = {
    **state["final"],                         # FinalReport fields
    "objective": ..., "dataset_type": plan["dataset_type"],
    "dataset_overview": dataset_overview(state),   # filename, rows, columns, column_types, missing_cells, date_range
    "data_quality": {"missing_values": ..., "duplicates": ..., "outliers": ...},   # from data_analyst metrics
    "financial_metrics": ...,                 # financial_analyst.metrics.financial_metrics or None
    "agent_findings": {agent: findings},
    "strategy": state.get("strategy"),
    "agents_used": plan["selected_agents"],
    "revisions": len(revision_log),
}
```

Charts: Financial Analyst charts first, then Data Analyst charts. Charts with empty `data` are skipped, duplicates are removed by `id`, and each chart is tagged with `agent`. One transaction inserts `Report(report_content=json.dumps(to_jsonable(content)), charts_data=to_jsonable(charts))`, then the status is set to `completed`.

`to_jsonable` converts NumPy/Pandas scalars, rounds floats to 4 decimals, and turns NaN/Inf/NaT into `null`.

## 12. PDF generation (`services/pdf_report.py`)

`build_report_pdf(analysis_id, report, created_at) -> bytes` uses ReportLab Platypus on A4 with 18 mm side margins and 16 mm top/bottom margins, in Helvetica.

Section order (each section only if its data exists):
1. Brand line, approval badge with dataset type, title, objective, meta line (analysis number, UTC time, dataset and rows, agents), divider
2. Executive summary
3. Report overview (KPI table)
4. Key insights (`key_trends`)
5. Financial insights
6. Recommendations sorted high → medium → low (title, priority, action, rationale, expected impact; kept together)
7. Opportunities, Risks
8. Data quality notes
9. Supervisor review notes
10. Footer on every page: "BizIntel AI · Analysis #N · Figures come from computed metrics only" and the page number

`_pdf_text` maps characters outside cp1252 (e.g. non-breaking hyphens, special spaces) to safe equivalents so built-in fonts never render missing-glyph boxes; `_p` then XML-escapes the text before building each `Paragraph`.

## 13. LLM call handling (`core/llm.py`)

```mermaid
flowchart TD
    A["structured_call(schema, system, user)"] --> C["model = _active_model()<br/>(fallback while primary exhausted)"]
    C --> D["invoke with json_schema strict<br/>inside semaphore (2 slots)"]
    D -->|ok| Z[return parsed model]
    D -->|429 per-day quota| E["mark model exhausted until retry-after;<br/>retry on fallback if configured"]
    D -->|429 other| F["sleep hint+1s (≤90s, default 15s);<br/>max 6 retries"]
    D -->|json_validate_failed / tool_use_failed| G["retry ≤2;<br/>if 'max completion tokens': reasoning_effort=low"]
    E --> C
    F --> D
    G --> D
    D -->|other error| X[raise]
```

**Text view** (readable in any Markdown viewer):

```text
structured_call(schema, system, user)
 -> model = _active_model()  (fallback while the primary's daily quota is used up)
 -> invoke with strict json_schema, inside the semaphore (2 slots)
      ok                          -> return the parsed result
      429 daily quota             -> mark model exhausted, retry on the fallback
      429 other                   -> wait hint + 1 s (default 15 s, max 90 s), retry
      json_validate_failed /
      tool_use_failed             -> retry (max 2); if output was cut off,
                                     use reasoning_effort = low
      any other error             -> raise
 (at most 7 attempts in total)
```

All retry paths share one loop of at most 7 attempts (`MAX_RATE_LIMIT_RETRIES + 1`). `_retry_after_seconds` parses hints such as `try again in 1h2m3.4s`. `get_llm()` builds `ChatGroq(max_retries=0)` so retries are controlled only here.

## 14. Sequence diagrams

### 14.1 Upload and start analysis

```mermaid
sequenceDiagram
    actor U as User
    participant FE as Frontend (/new)
    participant API as FastAPI
    participant CSV as csv_service
    participant MEM as dataset_store
    participant DB as PostgreSQL
    participant TH as Worker thread

    U->>FE: choose CSV
    FE->>API: POST /api/datasets/upload (multipart)
    API->>CSV: parse_csv + extract_metadata
    alt invalid
        API-->>FE: 400 detail
    else valid
        API->>DB: INSERT datasets + COMMIT
        API->>MEM: put(id, DataFrame)
        API-->>FE: 200 DatasetUploadOut (+preview)
    end
    U->>FE: objective + Start
    FE->>API: POST /api/analyses {dataset_id, objective}
    API->>DB: SELECT dataset
    API->>MEM: has(dataset_id)?
    API->>DB: INSERT analyses (pending) + COMMIT
    API->>TH: start run_analysis(...)
    API-->>FE: 202 {analysis_id, status}
    FE->>FE: router.push(/activity?id=analysis_id)
```

**Text view** (readable in any Markdown viewer):

```text
1. User picks a CSV -> Frontend: POST /api/datasets/upload (multipart)
2. API: parse_csv + extract_metadata
     invalid -> 400 detail
     valid   -> INSERT datasets + COMMIT -> dataset_store.put
                -> 200 DatasetUploadOut (+ preview)
3. User writes the objective and clicks Start -> POST /api/analyses
4. API: load dataset -> check it is in memory -> INSERT analyses (pending) + COMMIT
5. API starts run_analysis in a thread -> 202 {analysis_id, status}
6. Frontend opens /activity?id=analysis_id
```

### 14.2 Workflow execution and live monitoring

```mermaid
sequenceDiagram
    participant FE as Frontend (/activity)
    participant API as FastAPI
    participant G as LangGraph
    participant L as Groq
    participant DB as PostgreSQL

    G->>DB: status inspecting, planning
    G->>L: SupervisorPlan
    G->>DB: agent_run (plan), status analyzing + plan
    par Data Analyst
        G->>L: WorkerFindings (from Pandas results)
        G->>DB: agent_run + findings
    and Financial Analyst
        G->>L: WorkerFindings (from Pandas results)
        G->>DB: agent_run + findings
    end
    G->>L: SupervisorReview
    G->>DB: agent_run (review), review_status
    opt one revision
        G->>L: WorkerFindings (revised)
        G->>DB: agent_run + findings
        G->>L: SupervisorReview (no further revisions)
    end
    opt strategist selected
        G->>L: StrategyOutput
        G->>DB: agent_run + findings
    end
    G->>L: FinalReport
    G->>DB: agent_run (final), INSERT reports, status completed
    loop every 2s while active
        FE->>API: GET /api/analyses/{id}
        API->>DB: SELECT analysis + runs + findings
        API-->>FE: AnalysisOut
    end
```

**Text view** (readable in any Markdown viewer):

```text
1. Graph -> DB: status inspecting, then planning
2. Graph -> Groq: SupervisorPlan;  DB: plan run, status analyzing + plan
3. In parallel, for each selected analyst:
     Groq: WorkerFindings (from Pandas results) -> DB: agent_run + findings
4. Groq: SupervisorReview -> DB: review run + review_status
5. Optional, once: revised WorkerFindings -> DB;
     second SupervisorReview (no further revisions)
6. Optional (strategist selected): Groq StrategyOutput -> DB: agent_run + findings
7. Groq: FinalReport -> DB: final run, INSERT reports, status completed
Meanwhile, every 2 s while active:
   Frontend GET /api/analyses/{id} -> API reads analysis + runs + findings -> AnalysisOut
```

### 14.3 Report view and PDF download

```mermaid
sequenceDiagram
    actor U as User
    participant FE as Frontend (/reports)
    participant API as FastAPI
    participant DB as PostgreSQL
    participant PDF as pdf_report

    FE->>API: GET /api/analyses
    FE->>API: GET /api/analyses/{id}/report
    API->>DB: SELECT reports WHERE analysis_id
    API-->>FE: 200 ReportOut (or 404)
    U->>FE: Download PDF
    FE->>FE: show "Generating PDF..."
    FE->>API: GET /api/analyses/{id}/report.pdf
    API->>DB: SELECT reports
    API->>PDF: build_report_pdf(id, report, created_at)
    PDF-->>API: bytes
    API-->>FE: 200 application/pdf (attachment)
    FE->>FE: Blob saved as bizintel-report-{id}.pdf
```

**Text view** (readable in any Markdown viewer):

```text
1. Frontend: GET /api/analyses, then GET /api/analyses/{id}/report
     -> 200 ReportOut (or 404)
2. User clicks Download PDF -> button shows "Generating PDF..."
3. Frontend: GET /api/analyses/{id}/report.pdf
4. API: SELECT report -> build_report_pdf(id, report, created_at) -> PDF bytes
5. API -> 200 application/pdf (attachment)
6. Frontend saves the Blob as bizintel-report-{id}.pdf
```

## 15. Error handling flow

```mermaid
flowchart TD
    E[Exception in a graph node] --> W{node type}
    W -->|supervisor_plan / analyst / strategist| M["finish_run(status=failed, result={error})"]
    W -->|supervisor_review / final_review / generate_report / inspect_dataset| N[no run update]
    M --> P[exception propagates out of GRAPH.invoke]
    N --> P
    P --> Q["run_analysis: log.exception;<br/>analyses.status=failed;<br/>supervisor_plan.error = 'Type: message'"]
    Q --> R["UI: StatusBadge failed + friendlyError(error)"]
```

**Text view** (readable in any Markdown viewer):

```text
Exception in a graph node
  supervisor_plan / analyst / strategist   -> that run is marked failed with {error}
  supervisor_review / final_review /
  generate_report / inspect_dataset        -> no run update
-> the exception leaves GRAPH.invoke
-> run_analysis: logs it; analyses.status = failed;
   supervisor_plan.error = "Type: message"
-> UI: failed status badge + friendlyError(error)
```

Limitation (also in [HLD §8](HIGH_LEVEL_DESIGN.md#8-error-handling-strategy)): for nodes in the "no run update" branch that had already started a run, that `agent_runs` row stays `running`.

## 16. Testing

| File | Tests | Covers |
|---|---|---|
| `tests/test_analysis_tools.py` | 9 | CSV parsing/type detection, rejection rules, currency coercion, missing/duplicates, outliers/trend, financial metrics vs Pandas, missing financial columns, expense-ledger roles, unknown-tool filtering |
| `tests/test_graph_routing.py` | 2 | Only selected agents run; parallel analysts plus exactly one revision (LLM stubbed) |
| `tests/test_llm_fallback.py` | 4 | Fallback switch and stickiness, return to primary after quota frees, no-fallback failure, retry-after parsing |

Run: `backend/.venv/Scripts/python -m pytest backend/tests`. There are no frontend automated tests.
