# BizIntel AI — Product Requirements

| | |
|---|---|
| **Document** | Product Requirements Document (PRD) |
| **Applies to** | Current implementation in this repository |
| **Related** | [Technical Requirements](TECHNICAL_REQUIREMENTS.md) · [UI/UX Brief](UI_UX_BRIEF.md) · [High-Level Design](HIGH_LEVEL_DESIGN.md) |

Status legend: **Implemented**, **Partial**, **Planned/Proposed** (not in the code today).

---

## 1. Product vision

Give any business user the output of a small analytics team (a data analyst, a financial analyst and a strategy consultant) from a single CSV file and a plain-language question, with every number traceable to a real calculation and every agent step visible.

## 2. Problem statement

- Small and medium businesses have operational data (sales, expenses, customers, HR) in spreadsheets but lack analysts to turn it into decisions.
- Manual spreadsheet analysis is slow and error-prone.
- General-purpose chat assistants can produce plausible but **fabricated numbers**, which is unacceptable for business decisions.
- Different questions need different expertise (data quality, finance, strategy); a single generic analysis wastes effort or misses the point.

## 3. Target users

| Persona | Need | Typical dataset |
|---|---|---|
| Business owner / manager | "Where should we focus next quarter?" | Sales orders |
| Finance / operations staff | "Where is spending concentrated and where can we cut?" | Expense ledger |
| HR / people team | "What drives attrition and what should HR do?" | Employee records |
| Customer success / marketing | "What drives churn and which retention actions should we take?" | Customer records |
| Analyst / student | A fast, transparent first pass before deeper work | Any tabular CSV |

## 4. Core use cases

| ID | Use case | Status |
|---|---|---|
| UC-1 | Upload a CSV (or pick one of 3 bundled samples) and see its schema and a preview. | Implemented |
| UC-2 | Ask a business question and start an analysis. | Implemented |
| UC-3 | Watch the Supervisor plan, delegate, review and approve in real time. | Implemented |
| UC-4 | Understand *why* certain agents were or were not selected. | Implemented (Supervisor reasoning shown) |
| UC-5 | Read a concise report summary: KPIs, key insights, prioritized recommendations. | Implemented |
| UC-6 | Drill into the full report: charts, data quality, financial metrics, strategy, raw agent findings. | Implemented |
| UC-7 | Download the report as a PDF. | Implemented |
| UC-8 | Replay a finished run to see how the agents collaborated. | Implemented |
| UC-9 | Re-run an analysis with the same inputs. | Implemented (while the dataset is in memory) |

## 5. Main product features

| Feature | Description | Status |
|---|---|---|
| CSV ingestion | Validation, encoding/delimiter detection, numeric/date coercion, column profiling. | Implemented |
| Sample datasets | `sales_2025.csv` (1,512 rows), `customers.csv` (800), `expenses_2025.csv` (600) with suggested objectives. | Implemented |
| Supervisor planning | Dataset type, objective interpretation, agent selection with reasoning, per-agent tasks. | Implemented |
| Dynamic agent selection | Only needed agents run; unselected agents shown as "Not selected". | Implemented |
| Parallel analysts | Data and Financial Analysts run concurrently. | Implemented |
| Quality review | Supervisor approves or requests one revision with feedback. | Implemented |
| Strategy | Opportunities, risks and 3–5 prioritized recommendations linked to findings. | Implemented |
| Approved report | Title, executive summary, 4–8 KPIs, trends, data-quality notes, financial insights, review notes. | Implemented |
| Live Orchestration Flow | 3D (or 2D) visualization driven by recorded agent runs, with replay. | Implemented |
| PDF export | Server-generated PDF of the stored report. | Implemented |
| Overview dashboard | Counts, 24-hour activity sparklines, 2 most recent analyses, latest insights. | Implemented |

## 6. Functional requirements

| ID | Requirement | Priority | Status |
|---|---|---|---|
| PR-F1 | Accept `.csv` up to 10 MB / 200,000 rows / 200 columns; reject others with a clear message. | Must | Implemented |
| PR-F2 | Objective length 5–2,000 characters. | Must | Implemented |
| PR-F3 | Never display numbers that were not computed from the dataset. | Must | Implemented |
| PR-F4 | Show each agent's assigned task, tools run, findings and status. | Must | Implemented |
| PR-F5 | Show Supervisor decisions: plan, review (approve / revision), final approval. | Must | Implemented |
| PR-F6 | Mark failed analyses with a human-readable reason. | Must | Implemented (`friendlyError`) |
| PR-F7 | Report summary shows only KPIs reported for that dataset (no hard-coded metrics). | Must | Implemented |
| PR-F8 | Recommendations sorted by priority (high → medium → low). | Should | Implemented |
| PR-F9 | Analysis selectors list analyses oldest → newest; numbers come from a DB sequence and are never reused. | Should | Implemented |
| PR-F10 | Download the selected report as PDF with a loading state and error message. | Should | Implemented |

## 7. Non-functional requirements

| Area | Requirement | Status |
|---|---|---|
| Trust | Grounding rules in every LLM prompt; findings cite evidence metrics. | Implemented |
| Transparency | All steps persisted; replay uses real timestamps only. | Implemented |
| Responsiveness | Works on desktop and mobile widths; 3D defaults to 2D below 640 px. | Implemented |
| Resilience | Retries on rate limits and malformed LLM output; model fallback on daily quota. | Implemented |
| Privacy | Raw rows never leave the server; files not written to disk. | Implemented |
| Typical run time | About 1–3 minutes per analysis on the Groq free tier (observed; longer when rate-limited). | Observed, not guaranteed |

## 8. User workflows

```mermaid
flowchart LR
    A["Open New Analysis"] --> B{"Upload CSV<br/>or pick sample"}
    B --> C["Review schema and preview"]
    C --> D["Write business objective"]
    D --> E["Start analysis"]
    E --> F["Agent Activity: live flow"]
    F -->|"completed"| G["Reports: summary"]
    F -->|"failed"| H["Read reason, Run again or re-upload"]
    G --> I["View Full Report"]
    G --> J["Download PDF"]
```

**Text view** (readable in any Markdown viewer):

```text
Open New Analysis
  -> Upload a CSV (or pick a sample)
  -> Review schema and preview
  -> Write the business objective
  -> Start analysis
  -> Agent Activity (live flow)
       completed -> Reports: summary -> View Full Report / Download PDF
       failed    -> read the reason -> Run again or re-upload the CSV
```

1. **Analyze** — New Analysis → upload → objective → Start → redirected to Agent Activity for that analysis.
2. **Monitor** — Agent Activity shows the Orchestration Flow, specialist agent cards, Supervisor decisions and the execution log; updates every 2 s until completion.
3. **Consume** — "Open report" leads to Reports: summary first, "View Full Report" for details, "Download PDF" for sharing.
4. **Revisit** — Overview lists the 2 most recent analyses with actions (View report / View activity); Reports and Agent Activity have analysis selectors.

## 9. Business value

- Minutes instead of days for a first analytical pass.
- Lower risk of acting on fabricated numbers because calculations are deterministic and visible.
- Expertise is applied selectively, which keeps reports focused on the question asked.
- Shareable output (PDF) for stakeholders who do not use the app.

## 10. Product scope

**In scope (current release):** single-user local web app; CSV input; four agents; one revision cycle; English reports; PDF export; PostgreSQL persistence.

**Out of scope (current release):** authentication, teams/sharing, non-CSV formats, scheduled or recurring analyses, editing reports, deleting data from the UI, multi-language report output, cloud deployment configuration.

## 11. Current limitations

| Limitation | Impact |
|---|---|
| Datasets held in process memory only | After a backend restart, "Run again" fails until the CSV is re-uploaded. |
| Groq free-tier quotas (observed 200k tokens/day per model, ~30–40k tokens per analysis) | Roughly 5 analyses/day per model; fallback model extends capacity. |
| No authentication | Anyone who can reach the API can read all analyses. |
| One revision cycle | Weak findings after one revision are approved with notes rather than re-run. |
| Reports in English only | Users who prefer other languages read English output. |
| Stuck "running" Supervisor step on failure | A failed run may show the last Supervisor step as running in Agent Activity. |
| No UI to delete analyses | Clean-up requires direct database access. |

## 12. Future enhancements (proposed, not implemented)

- Persist uploaded files (object storage) so analyses survive restarts.
- User accounts, workspaces and sharing.
- Excel/Parquet input; larger files via streaming.
- Configurable revision depth and agent catalog.
- Report localization (e.g. Urdu/Roman Urdu).
- Delete/archive analyses from the UI.
- Mark in-flight agent runs as failed when the analysis fails.
- Deployment artefacts (Docker, CI) and monitoring.
