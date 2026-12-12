# BizIntel AI — High-Level Design

| | |
|---|---|
| **Document** | High-Level Design (HLD) |
| **Applies to** | Current implementation (local development deployment) |
| **Related** | [Technical Requirements](TECHNICAL_REQUIREMENTS.md) · [Product Requirements](PRODUCT_REQUIREMENTS.md) · [Backend Schema](BACKEND_SCHEMA.md) · [Low-Level Design](LOW_LEVEL_DESIGN.md) |

---

## 1. System overview

BizIntel AI is a three-tier web application with an LLM-driven orchestration layer:

1. **Presentation**: Next.js single-page experience (client components) that calls the REST API and polls for progress.
2. **Application**: a FastAPI service that validates uploads, persists records, and runs a LangGraph multi-agent workflow in a background thread per analysis.
3. **Data and AI**: Neon PostgreSQL holds metadata, execution logs and reports. An in-process cache holds uploaded DataFrames. The Groq API provides LLM reasoning.

The key design principle is a **split between calculation and reasoning**. Deterministic Pandas tools compute every metric. The LLM only plans, selects tools and columns, interprets computed summaries, reviews, and writes prose.

## 2. Architecture

```mermaid
flowchart TB
    UI["Frontend<br/>Next.js · port 3010"]
    API["Backend API<br/>FastAPI · port 8010"]
    AG["AI agents<br/>Supervisor + 3 specialists"]
    TOOLS["Pandas tools<br/>all calculations"]
    LLM["Groq LLM<br/>reasoning and writing"]
    DB[("Neon PostgreSQL<br/>runs, findings, reports")]

    UI -->|REST API| API
    API -->|starts analysis| AG
    AG -->|numbers| TOOLS
    AG -->|summaries only| LLM
    AG -->|saves every step| DB
    API -->|reads and writes| DB
```

**Text view** (readable in any Markdown viewer):

```text
Frontend (Next.js, port 3010)
   |  REST API
   v
Backend API (FastAPI, port 8010) ---- reads and writes ----> Neon PostgreSQL
   |  starts analysis                                          ^
   v                                                           |
AI agents (Supervisor + 3 specialists) --- saves every step ---+
   |-- numbers --------> Pandas tools (all calculations)
   '-- summaries only -> Groq LLM (reasoning and writing)
```

Internal pieces (CSV service, in-memory dataset store, run log, PDF renderer, LLM retry/fallback client) are listed in §3 below.

## 3. Component responsibilities

| Component | Location | Responsibility |
|---|---|---|
| App shell and pages | `frontend/src/app`, `frontend/src/components` | Navigation, forms, live activity, report rendering, 3D/2D orchestration view |
| API client | `frontend/src/lib/api.ts` | Typed fetch wrappers, status helpers, friendly error mapping |
| REST API | `backend/main.py`, `backend/app/api/routes.py` | Health, upload, analysis lifecycle, report JSON/PDF, stats |
| Configuration | `backend/app/core/config.py` | Environment-driven settings |
| LLM client | `backend/app/core/llm.py` | Groq model construction, structured output, retries, quota fallback |
| CSV service | `backend/app/services/csv_service.py` | Validation, type coercion, metadata, preview |
| Dataset store | `backend/app/services/dataset_store.py` | Process-local LRU cache of DataFrames |
| Analysis tools | `backend/app/services/analysis_tools.py` | All numeric computation and chart specs |
| Run log | `backend/app/services/run_log.py` | Persist statuses, agent runs and findings |
| Agents | `backend/app/agents/*` | Prompts and structured LLM calls per role |
| Workflow | `backend/app/graph/workflow.py` | LangGraph state machine, routing, report assembly |
| PDF renderer | `backend/app/services/pdf_report.py` | A4 PDF from stored report JSON |
| Database | `backend/app/database/session.py`, `backend/app/models/models.py` | Engine, sessions, ORM models |

## 4. Frontend–backend communication

- **Protocol:** HTTP/JSON over REST. Uploads use `multipart/form-data`. The PDF is a binary response.
- **Base URL:** `NEXT_PUBLIC_API_URL` (default `http://localhost:8010`). CORS on the backend allows only `CORS_ORIGINS`.
- **Asynchrony:** `POST /api/analyses` returns `202` with the analysis id. The UI polls `GET /api/analyses/{id}` every 2 seconds until the status leaves the active set. There are no WebSockets or server-sent events.
- **Caching:** all client requests use `cache: "no-store"`. The PDF response sets `Cache-Control: no-store`.
- **Errors:** FastAPI `{"detail": …}` bodies are surfaced as `Error(message)` and mapped to user-friendly text.

Endpoint details: [LLD §4](LOW_LEVEL_DESIGN.md#4-api-endpoint-specifications).

## 5. AI orchestration architecture

```mermaid
flowchart LR
    S([START]) --> I[inspect_dataset]
    I --> P[supervisor_plan]
    P -- "Send: selected analysts" --> DA[data_analyst]
    P -- "Send: selected analysts" --> FA[financial_analyst]
    P -- "no analyst tasks" --> X{strategist selected?}
    DA --> RV[supervisor_review]
    FA --> RV
    RV -- "revision requested and none used yet" --> DA
    RV -- "revision requested and none used yet" --> FA
    RV -- "approved" --> X
    X -- yes --> BS[business_strategist]
    X -- no --> FR[final_review]
    BS --> FR
    FR --> G[generate_report]
    G --> E([END])
```

**Text view** (readable in any Markdown viewer):

```text
START
 1. inspect_dataset
 2. supervisor_plan
 3. data_analyst || financial_analyst    (only the selected ones, in parallel)
 4. supervisor_review
      revision requested (allowed once)  -> back to step 3 for the named analysts
      approved                           -> step 5
 5. business_strategist                  (only if selected; otherwise go to 6)
 6. final_review
 7. generate_report
END
```

- **Dynamic selection.** The Supervisor sees column metadata (never rows) plus the objective, and returns a `SupervisorPlan`. The plan is then validated by `sanitize_plan` against real tool registries and real column names.
- **Parallelism.** LangGraph `Send` fans out to the selected analysts in the same super-step. Their outputs merge into state through reducer functions.
- **Review loop.** `supervisor_review` may request revisions only while `revision_count < MAX_REVISIONS (1)`. Revision tasks reuse the original task plus extra tools, columns and feedback.
- **Grounding.** Each LLM call receives only computed results, under explicit grounding rules. The strategist's `supporting_findings` are cross-checked against real finding titles (`linked_findings_verified`).
- **LLM resilience.** At most two concurrent calls; waits on 429; retries on schema-validation failures; reduces reasoning effort when output is truncated; switches to the fallback model when the daily quota is exhausted.

Node-level logic: [LLD §7–§11](LOW_LEVEL_DESIGN.md#7-langgraph-state-and-graph).

## 6. Data flow

| Step | Data | From → To |
|---|---|---|
| 1 | CSV bytes | Browser → API (multipart) |
| 2 | DataFrame | CSV service → in-memory store |
| 3 | Column metadata | API → `datasets.columns` |
| 4 | Metadata + objective | Workflow → LLM (Supervisor plan) |
| 5 | Plan | Workflow → `analyses.supervisor_plan`, `agent_runs` |
| 6 | DataFrame → computed metrics + charts | Pandas tools (in process) |
| 7 | Computed summaries (compacted) | Workflow → LLM (analysts, reviewer, strategist, final review) |
| 8 | Findings, decisions | Workflow → `agent_runs.result`, `findings` |
| 9 | Report JSON + chart specs | Workflow → `reports` |
| 10 | Report JSON / PDF | API → Browser |

Raw rows never leave the backend process and are never written to disk or to the database.

## 7. Lifecycles

### 7.1 Dataset upload lifecycle

```mermaid
flowchart LR
    U[File selected] --> V{Validate<br/>ext, size, binary,<br/>encoding, parse,<br/>rows, cols, names}
    V -- invalid --> E[400 with reason]
    V -- valid --> C[Coerce numeric/date types]
    C --> M[Extract metadata]
    M --> D[(INSERT datasets)]
    D --> S[Store DataFrame in memory]
    S --> R[200: metadata + 10-row preview]
```

**Text view** (readable in any Markdown viewer):

```text
File selected
 -> validate: extension, size, binary, encoding, parse, rows, columns, names
      invalid -> 400 with the reason
 -> coerce numeric / date types
 -> extract metadata
 -> INSERT datasets row
 -> keep the DataFrame in memory
 -> 200: metadata + 10-row preview
```

Lifetime: the database row is permanent. The DataFrame lives until the backend restarts or is evicted after 20 newer uploads. `GET /api/datasets` exposes `in_memory`.

### 7.2 Analysis lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: POST /api/analyses
    pending --> inspecting
    inspecting --> planning
    planning --> analyzing
    analyzing --> reviewing
    reviewing --> analyzing: one revision
    reviewing --> strategizing: strategist selected
    reviewing --> finalizing: no strategist
    strategizing --> finalizing
    finalizing --> completed: report stored
    inspecting --> failed
    planning --> failed
    analyzing --> failed
    reviewing --> failed
    strategizing --> failed
    finalizing --> failed
    completed --> [*]
    failed --> [*]
```

**Text view** (readable in any Markdown viewer):

```text
pending -> inspecting -> planning -> analyzing -> reviewing
reviewing  -> analyzing     (one revision only)
reviewing  -> strategizing  (strategist selected) -> finalizing
reviewing  -> finalizing    (no strategist)
finalizing -> completed     (report stored)
any active state -> failed  (error saved in supervisor_plan.error)
```

On failure the exception text is stored in `analyses.supervisor_plan.error`.

### 7.3 Report generation lifecycle

1. `final_review`: the Supervisor writes a `FinalReport`, and all findings are marked `approved` or `approved_with_notes`.
2. `generate_report`: the final report is merged with objective, dataset overview, data-quality metrics, financial metrics, agent findings, strategy, agents used and the revision count. Charts are collected and de-duplicated. One `reports` row is inserted, and the status becomes `completed`.
3. `GET /api/analyses/{id}/report`: the JSON is parsed and returned with charts.
4. `GET /api/analyses/{id}/report.pdf`: the stored JSON is rendered to PDF on every request. PDFs are not stored.

## 8. Error handling strategy

| Layer | Strategy |
|---|---|
| Upload | `CSVValidationError` → HTTP 400 with a human-readable reason |
| Request validation | Pydantic → HTTP 422 |
| Missing resources | HTTP 404 (`Dataset not found.`, `Analysis not found.`, `Report not available yet.`) |
| Restart data loss | HTTP 409 when starting an analysis on a dataset no longer in memory; `RuntimeError` inside the workflow |
| Tool errors | Caught per tool and recorded in `tool_errors`; the agent continues |
| LLM errors | Retries (429, schema validation, truncation) and model fallback; otherwise the exception propagates |
| Workflow errors | The failing worker/strategist/planning run is marked `failed`; the analysis is marked `failed` with the error message |
| UI | `ErrorNotice` components; `friendlyError()` maps rate-limit, memory, schema and API-key errors |

Known gap: a failure inside `supervisor_review` or `final_review` leaves that Supervisor `agent_runs` row in status `running`.

## 9. Security considerations

| Topic | Current design |
|---|---|
| Secrets | `GROQ_API_KEY` and `DATABASE_URL` are read from the environment (`backend/.env`, git-ignored) and never sent to the browser |
| Transport | DB connections use `sslmode=require` for Neon/Supabase; the app itself serves plain HTTP locally |
| CORS | Allow-list from `CORS_ORIGINS`; all methods and headers allowed for those origins |
| Injection | No execution of LLM-generated code or SQL; ORM-parameterised queries; tools and columns validated against allow-lists |
| Data minimisation | Only metadata and aggregates go to the LLM provider |
| Input limits | Size, rows, columns, binary detection, duplicate column names |
| Authentication | **None**: every endpoint is unauthenticated. Suitable only for local or trusted use |
| Rate limiting | **None** at the API layer |

## 10. Scalability considerations

- **Stateful process.** The DataFrame cache is per process, so the backend cannot be horizontally scaled or restarted without losing in-flight datasets. Scaling would require external storage for uploads (not implemented).
- **Thread-per-analysis.** Each analysis runs in a daemon thread. There is no queue, no concurrency cap beyond the LLM semaphore (2), and no recovery of in-flight runs after restart.
- **LLM throughput.** Bounded by Groq quotas (observed per model: 8k TPM and 200k TPD on the free tier). The fallback model roughly doubles daily capacity.
- **Database.** Five small tables with FK indexes; list endpoints are capped at 100 rows. Connection pool: 5 plus 5 overflow.
- **PDF.** Rendered on demand in the request thread; cost grows with report size only.

## 11. Deployment architecture (current)

```mermaid
flowchart LR
    subgraph Dev["Developer machine (Windows)"]
        FE["Next.js dev server<br/>npm run dev · :3010"]
        BE["uvicorn main:app · :8010<br/>backend/.venv"]
    end
    Browser --> FE
    Browser --> BE
    BE -->|TLS| Neon[("Neon PostgreSQL<br/>ap-southeast-1")]
    BE -->|HTTPS| Groq["Groq API"]
```

**Text view** (readable in any Markdown viewer):

```text
Browser -> Next.js dev server (npm run dev, port 3010)
Browser -> uvicorn backend (port 8010, backend/.venv)
Backend -> Neon PostgreSQL (TLS, ap-southeast-1)
Backend -> Groq API (HTTPS)
```

- Launch configurations are in `.claude/launch.json` (backend on port 8010, frontend on port 3010).
- The schema is applied manually from `backend/sql/schema.sql`.
- **Not present in the repository:** Dockerfiles, CI/CD pipelines, production server configuration, reverse proxy/TLS setup and hosting manifests. A production deployment would need at least authentication, persistent upload storage, a task queue and HTTPS. These are recommendations, not current design.
