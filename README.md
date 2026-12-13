# BizIntel AI

> Upload a CSV, describe what you want to know, and get a reviewed business report back.

BizIntel AI is a multi-agent business intelligence app. A supervisor agent built on **LangGraph**
looks at your dataset, decides which specialist agents the question needs, runs them in parallel,
reviews what they found, and turns the approved findings into a report with charts and a PDF export.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.167-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-agents-1C3C3C)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-4169E1?logo=postgresql&logoColor=white)
![Groq](https://img.shields.io/badge/LLM-Groq-F55036)
![Vercel](https://img.shields.io/badge/Deployed%20on-Vercel-000000?logo=vercel&logoColor=white)

**Live demo:** [bizintel-ai-swart.vercel.app](https://bizintel-ai-swart.vercel.app) ·
**API:** [biz-intel-ai-indol.vercel.app/docs](https://biz-intel-ai-indol.vercel.app/docs)

> The demo runs on free tiers (Vercel Hobby, Neon, Groq). An analysis takes 1–3 minutes, and the
> first request after a quiet period can be slow while the database wakes up.

---

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Deployment](#deployment)
- [API reference](#api-reference)
- [Testing](#testing)
- [Known limitations](#known-limitations)

---

## Features

- **Dynamic agent selection.** The supervisor only runs the agents a question needs, so a data-quality
  question doesn't trigger a financial analysis.
- **Numbers you can trust.** Every figure comes from a fixed set of tested Pandas tools. The LLM picks
  tools and columns and explains the results, but never writes or runs code or SQL.
- **Privacy by design.** Raw rows never reach the LLM. It only sees summaries and tool output.
- **Serverless-ready.** Datasets are stored in PostgreSQL and each analysis runs inside one request,
  so frontend and backend both deploy on Vercel's free plan.
- **Built-in review step.** The supervisor checks the analysts' findings and can send work back once
  for revision before anything reaches the report.
- **Live agent activity.** The UI shows the plan, which agents are running, and their progress.
- **Reports with charts and a PDF export**, saved in PostgreSQL so they're still there after a restart.

## How it works

```mermaid
flowchart LR
    A[Upload CSV] --> B[Inspect dataset]
    B --> C{Supervisor plan}
    C -->|if needed| D[Data Analyst]
    C -->|if needed| E[Financial Analyst]
    D --> F{Supervisor review}
    E --> F
    F -->|revise, max 1| C
    F --> G[Business Strategist]
    G --> H[Final review]
    H --> I[Report + PDF]
```

| Agent | Responsibility | Tools |
|---|---|---|
| **Supervisor** | Plans the run, picks agents, reviews findings, approves the final report | [`supervisor.py`](backend/app/agents/supervisor.py) |
| **Data Analyst** | Profiling, missing values, duplicates, distributions, outliers, trends | 7 Pandas tools |
| **Financial Analyst** | Revenue, expenses, profit, margins, trends, anomalies, segments | 4 Pandas tools |
| **Business Strategist** | Opportunities, risks and recommendations linked to findings | [`strategist.py`](backend/app/agents/strategist.py) |

The graph is defined in [`backend/app/graph/workflow.py`](backend/app/graph/workflow.py). Analysts
are dispatched with LangGraph `Send`, so they run in parallel.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui, Recharts, React Three Fiber |
| Backend | FastAPI, LangGraph, LangChain, Pandas, NumPy, SQLAlchemy 2, ReportLab |
| LLM | Groq (`openai/gpt-oss-120b`, with `openai/gpt-oss-20b` as fallback) |
| Database | PostgreSQL on Neon |
| Hosting | Vercel (frontend and backend) |

## Project structure

```
BizIntel_AI/
├── backend/
│   ├── app/
│   │   ├── agents/       # supervisor, analysts, strategist
│   │   ├── api/          # FastAPI routes
│   │   ├── core/         # settings, LLM client
│   │   ├── database/     # SQLAlchemy engine and sessions
│   │   ├── graph/        # LangGraph workflow
│   │   ├── models/       # ORM models
│   │   ├── schemas/      # Pydantic schemas
│   │   └── services/     # analysis tools, CSV parsing, PDF reports
│   ├── sql/schema.sql    # database schema
│   ├── tests/
│   └── main.py
├── frontend/
│   └── src/
│       ├── app/          # pages: overview, new analysis, activity, reports
│       ├── components/
│       └── lib/api.ts    # API client
├── docs/                 # design docs and sample datasets
├── deploy/huggingface/   # optional: backend as a Hugging Face Space
└── render.yaml           # optional: backend on Render
```

## Getting started

### Prerequisites

- Python 3.11+
- Node.js 20+
- A PostgreSQL database ([Neon](https://neon.tech) free tier works)
- A [Groq API key](https://console.groq.com/keys)

### 1. Clone

```bash
git clone https://github.com/AreebAbdulGhani76/BizIntel-AI.git
cd BizIntel-AI
```

### 2. Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate   |   macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

Create `backend/.env` (see [`.env.example`](.env.example)):

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
CORS_ORIGINS=http://localhost:3010
FRONTEND_URL=http://localhost:3010
```

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL URL. `postgresql://` works as-is; the psycopg driver is added automatically. | local Postgres |
| `GROQ_API_KEY` | Groq API key | — |
| `GROQ_MODEL` | Main model | `openai/gpt-oss-120b` |
| `GROQ_FALLBACK_MODEL` | Used when the main model hits its daily quota | `openai/gpt-oss-20b` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:3000` |
| `FRONTEND_URL` | Where `/` on the API redirects to | `http://localhost:3010` |
| `MAX_UPLOAD_MB` / `MAX_ROWS` | CSV limits | `10` / `200000` |
| `STALE_RUN_MINUTES` | Mark runs still going after this long as failed | `10` |

Create the tables (safe to re-run, all statements use `IF NOT EXISTS`):

```bash
psql "$DATABASE_URL" -f sql/schema.sql
```

Start the API:

```bash
uvicorn main:app --reload --port 8010
```

Check it at http://localhost:8010/api/health. Interactive docs are at http://localhost:8010/docs.

### 3. Frontend

```bash
cd frontend
npm install
cp .env.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:8010
npm run dev
```

Open http://localhost:3010. Sample CSVs to try are in [`docs/sample_data/`](docs/sample_data).

## Deployment

Both apps deploy to **Vercel** as two projects from this repository. The database stays on Neon.

| Part | Where | Root directory | Environment variables |
|---|---|---|---|
| Database | Neon | — | Run `backend/sql/schema.sql` once (safe to re-run; it also upgrades older databases) |
| Backend | Vercel | `backend` | `DATABASE_URL`, `GROQ_API_KEY`, `CORS_ORIGINS`, `FRONTEND_URL` |
| Frontend | Vercel | `frontend` | `NEXT_PUBLIC_API_URL` |

1. **Backend.** Vercel → Add New → Project → import this repo → set Root Directory to `backend`.
   Vercel detects FastAPI from `main.py` and `requirements.txt`. Add the variables above, deploy, and
   check `https://<backend>.vercel.app/api/health`.
2. **Frontend.** Import the repo again as a second project with Root Directory `frontend` and set
   `NEXT_PUBLIC_API_URL` to the backend URL (no trailing slash). The value is built into the bundle,
   so redeploy if it changes.
3. **CORS.** Set `CORS_ORIGINS` and `FRONTEND_URL` on the backend project to the frontend URL and redeploy.

**Checklist** (each of these caused a real issue during the first deployment):

- Use each project's **production domain** (Settings → Domains), not a per-deployment URL; those
  change on every deploy.
- Write URLs as `https://name.vercel.app`, with the scheme and no trailing slash. The backend and
  frontend now add a missing `https://` themselves, but CORS matches origins exactly.
- Store `NEXT_PUBLIC_API_URL` as a **Config** variable, not a Secret. It is public by design
  (the browser needs it), and Vercel rejects `NEXT_PUBLIC_` variables stored as Secrets.
- `NEXT_PUBLIC_*` values are read at build time: **redeploy** the frontend after changing it.
- Set the backend's **Function Region** (Settings → Functions) to the database's region
  (`sin1` for a Neon project in `ap-southeast-1`). Each analysis makes many database writes.
- Fluid Compute must stay enabled; it gives functions the 300 s limit the analysis needs.
- Check the backend at `/api/health` (`"database": true, "llm_configured": true`). Its `/` only
  redirects to the frontend, and `/health` or `/api` on their own return 404.

**How it runs serverless.** Uploaded CSVs are stored in the `datasets` table, so any function instance
can load them. `POST /api/analyses` only creates the analysis; the frontend then calls
`POST /api/analyses/{id}/run`, which runs the whole agent graph inside that request (Vercel Hobby
allows up to 300 s; a typical run takes 1–3 min) while the UI polls for progress. Runs that never
finish are marked failed after `STALE_RUN_MINUTES` (default 10).

The backend also runs anywhere a normal Python server runs: [`render.yaml`](render.yaml) for Render,
[`backend/Procfile`](backend/Procfile) for Railway/Heroku-style hosts, and
[`deploy/huggingface`](deploy/huggingface) for a Hugging Face Docker Space.

## API reference

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/datasets/upload` | Upload a CSV (multipart `file`). Returns metadata and a preview. |
| `GET` | `/api/datasets` | Dataset history |
| `POST` | `/api/analyses` | Create an analysis: `{ "dataset_id", "objective" }` → `202` with `analysis_id` |
| `POST` | `/api/analyses/{id}/run` | Run a pending analysis to completion (long request; `409` if already started) |
| `GET` | `/api/analyses` | All analyses |
| `GET` | `/api/analyses/{id}` | Status, supervisor plan and agent runs |
| `GET` | `/api/analyses/{id}/agents` | Agent execution history |
| `GET` | `/api/analyses/{id}/report` | Final report with chart data |
| `GET` | `/api/analyses/{id}/report.pdf` | Report as PDF |
| `GET` | `/api/stats` | Dashboard counts |
| `GET` | `/api/health` | Database and LLM status |

## Testing

```bash
cd backend
pytest -q
```

- `test_analysis_tools.py` checks every tool against direct Pandas calculations.
- `test_graph_routing.py` covers agent selection, parallel fan-out, the one-revision cap, and
  skipping agents that weren't selected. The LLM and database are replaced with test doubles.
- `test_llm_fallback.py` covers switching to the fallback model when the quota runs out.

## Known limitations

- An analysis must finish within the host's request time limit (300 s on Vercel Hobby). Slow LLM
  responses can push a run past it; the run is then marked failed and can be started again.
- If the browser tab is closed right after creating an analysis, before the run request is sent,
  the analysis stays queued until it is marked failed.
- Groq's free tier allows about 8,000 tokens per minute, so one analysis takes roughly 1–3 minutes.
  The client limits itself to 2 concurrent calls and retries after the wait Groq asks for.
- Progress updates use polling every 2 seconds, not server-sent events.
- There is no authentication yet.

## Author

**Areeb Abdul Ghani**, [@AreebAbdulGhani76](https://github.com/AreebAbdulGhani76)
