# BizIntel AI — UI/UX Brief

| | |
|---|---|
| **Document** | UI/UX Brief (as implemented) |
| **Applies to** | `frontend/src` (Next.js 16 App Router) |
| **Related** | [Product Requirements](PRODUCT_REQUIREMENTS.md) · [Low-Level Design §3](LOW_LEVEL_DESIGN.md#3-frontend-module-structure) |

This brief documents the interface that exists today. It is not a redesign proposal.

---

## 1. Design direction

- **Premium, minimal enterprise BI.** Light canvas (`--canvas #f7f7f8`), white cards with soft shadows and rounded corners (`--radius 0.625rem`, cards typically `rounded-2xl`), indigo brand (`--brand #4f46e5`) with violet gradients for primary actions.
- **Semantic status colors:** success `--ok #059669`, warning `--warn #b45309`, error `--bad #dc2626`, each with `-soft` and `-line` variants.
- **Typography:** Geist Sans (UI) and Geist Mono via `next/font`.
- **Icons:** Lucide.
- **Agent color identity** (used in the Orchestration Flow): Supervisor stages indigo/violet, Data Analyst blue `#2f7cf6`, Financial Analyst green `#10b981`, Business Strategist amber `#f59e0b`, Report violet `#8b5cf6`.
- **Honest UI:** every status, duration and finding shown comes from the API; nothing is simulated. Values that do not exist are shown as absent rather than invented (for example, KPI cards show the report's own context text instead of trend percentages).
- Dark-mode tokens exist in `globals.css` (`.dark`), but no theme toggle is exposed; the app renders in light mode.

## 2. Navigation structure

| Route | Label | Icon | Purpose |
|---|---|---|---|
| `/` | Overview | House | Dashboard |
| `/new` | New Analysis | CirclePlus | Upload + objective |
| `/activity?id={n}` | Agent Activity | Bot | Live/recorded execution |
| `/reports?id={n}[&view=full]` | Reports | FileText | Report summary / full report |

The selected analysis is carried in the `id` query parameter, so views are linkable and survive refresh.

## 3. Shared sidebar and branding (`components/app-shell.tsx`)

- **Large screens (`lg`, ≥1024 px):** fixed dark-navy sidebar (`#0f1433`) with
  - logo tile + "BizIntel AI" + "Multi-Agent Business Intelligence",
  - four nav items; the active item has a gradient highlight,
  - a persistent bottom card: sparkle icon + "Smarter insights. Better decisions." over a decorative purple wave (SVG).
- **Small screens:** sticky dark top bar with logo and a horizontally scrollable nav row.
- The sidebar has no system-status panel.

## 4. Pages

### 4.1 Overview (`app/page.tsx`)

| Section | Content | Data source |
|---|---|---|
| Header | Title, subtitle, "New Analysis" and "View Reports" buttons | static |
| KPI cards (4) | Datasets Uploaded, Analyses Run, Completed, Failed; each with "+N in last 24h" and a sparkline of the last 24 h | `/api/stats`, `/api/analyses`, `/api/datasets` |
| Recent Analyses | Table of the **2** newest analyses (by `created_at`): Objective, Dataset (hidden on small screens), Started, Status, Action menu (View report / View activity). Failed rows show a friendly error line. | `/api/analyses` |
| Latest Insights | Most recent completed report: title, summary, 3 KPIs, a breakdown chart (uses `share_pct` when present), "Open Report" | `/api/analyses/{id}/report` |

### 4.2 New Analysis (`app/new/page.tsx`)

Two numbered steps:

1. **Dataset** — drag-and-drop or click to upload (`accept=".csv,text/csv"`), or choose one of three sample datasets (Sales orders, Customer records, Expense ledger). After upload: file name, size, rows, columns, column chips colored by kind (numeric, date, categorical, text), and a preview table. "Replace" resets the upload.
2. **Business objective** — textarea (5–2,000 characters) with example chips ("Assess data quality and summarize the key patterns", "Analyze profitability and financial trends over time", "Identify growth opportunities and the biggest risks"). Picking a sample pre-fills its suggested objective if the field is empty.

"Start analysis" is enabled when both steps are valid; on success the user is redirected to `/activity?id={analysis_id}`. Upload and start errors render as inline `ErrorNotice`s.

### 4.3 Agent Activity (`app/activity/page.tsx`)

| Section | Behavior |
|---|---|
| Header | Analysis selector (oldest → newest, default newest) and "New analysis" button |
| Context panel | Objective, dataset, analysis number, start time, elapsed/total time, status banner (In progress / Completed / Failed), "Open report" when available, "Run again" |
| **Orchestration Flow** | See §5 |
| Specialist agents | One card per agent: role, Selected/Not selected, assigned task, tools run, summary, findings with evidence, limitations, attempts, duration; failure shown with a friendly message |
| Supervisor decisions | Timeline of planning, review(s) (approved / revision requested with feedback) and final approval |
| Execution log | Every recorded `agent_runs` row in order with timestamps and durations |

Polling: every 2 s while status is one of `pending, inspecting, planning, analyzing, reviewing, strategizing, finalizing`; stops on `completed`/`failed` and refreshes the selector list.

### 4.4 Reports (`app/reports/page.tsx`, `app/reports/report-summary.tsx`)

**Header:** document icon, "Reports", subtitle; a pill-shaped analysis selector (only analyses with a report, oldest → newest, label `#id · date · objective`) and a **Refresh** button (spins while reloading).

**Summary view (default):**

| Block | Content |
|---|---|
| Report header card | "Supervisor Approved" (or "Approved with notes") badge, dataset-type badge, title, objective, date • time, analysis number, file name, agents used; decorative report illustration; action area (§6) |
| Report Overview | Up to 4 KPI cards from `report.kpis` (icon chosen from the label; value; context line). Grid adapts to 1–4 cards. Empty state if no KPIs. |
| Key Insights | Up to 4 items from `key_trends` (fallback: financial insights, then analyst finding titles); "View Details" link to the full report |
| Recommendations | Top 3 by priority with numbered badges, priority pill and action text; explicit message when the Strategist was not selected |

**Full view (`&view=full`):** "Back to summary" link, "Agent activity" button, then the detailed report with tabs: Summary, Charts & trends, Data quality, Financial (only when the Financial Analyst ran), Strategy, Agent findings.

## 5. Orchestration Flow visualization (`components/orchestration-3d/*`)

**Model.** `orchestration-graph.ts` derives a graph purely from recorded data (`agent_runs` status/timestamps/stages and `supervisor_plan.selected_agents`). Nodes: 1 Supervisor planning → 2 Agent selection → 3a Data Analyst ∥ 3b Financial Analyst → 4 Findings review → 5 Business Strategist → 6 Approve & report. Revision arcs (amber) are drawn only when a worker has more than one attempt.

**Node states.** Waiting (muted), Selected/Queued, Running (bobbing node, particles on active pipes), Completed (green check), Failed (red), Not selected (faded, no connections), Did not run (after a failed analysis).

**Interactions.**

| Control | Behavior |
|---|---|
| Drag / scroll | Orbit and zoom (no pan; distance 7–28; damped) |
| Click node or label | Opens a details panel: role, status, duration, start time, attempts, assigned instructions, tools, findings, review decisions, report link |
| Click empty space | Closes the panel |
| Reset view | Restores the camera |
| 3D / 2D toggle | 2D renders the existing pipeline component |
| Replay run | Replays the recorded run compressed to 15 s (progress bar and "m:ss / m:ss · N× speed" chip); Stop replay ends it |
| Status chip | "Live · updates every 2s", "Replaying recorded run…", "Run failed" or "Completed run" |

**Fallbacks.** Without WebGL, a notice is shown and 2D is used. Widths below 640 px default to 2D (3D remains selectable). `prefers-reduced-motion` switches rendering to on-demand frames (no continuous animation). Labels are a single DOM overlay projected from 3D anchors.

**Layout.** Scene height 360 px (440 px from `sm`); legend top-left, hint bottom-right; details panel overlays on the right on `lg`, stacks below the scene on smaller screens.

## 6. PDF download interaction

Located in the report header action area, beside **View Full Report** (primary, purple gradient):

| State | Presentation |
|---|---|
| Idle | Secondary white button, subtle purple border, Lucide `Download` icon, "Download PDF" |
| Loading | Spinner + "Generating PDF...", button disabled, `aria-busy` |
| Success | Browser download of `bizintel-report-{id}.pdf`; button returns to idle |
| Error | Red inline message under the buttons (`role="alert"`), e.g. backend unreachable or HTTP error detail |

Both buttons share height (44 px), radius and padding, lift slightly on hover, and stack full-width on small screens.

## 7. Shared components and interaction behavior

| Component | Location | Use |
|---|---|---|
| `PageHeader`, `Panel`, `PanelHeader`, `SectionHeader`, `Label` | `components/kit/layout.tsx` | Page and card structure |
| `StatusBadge`, `Tag`, `StatusDot` | `components/kit/status.tsx` | Status pills and tags |
| `EmptyState`, `ErrorNotice`, `Shimmer`, `PageSkeleton` | `components/kit/feedback.tsx` | Empty, error and loading states |
| `StatTile`, `KeyValueList`, `Disclosure`, `BulletList` | `components/kit/data.tsx` | Data presentation |
| `FindingList` | `components/findings.tsx` | Findings with severity and evidence |
| `ChartCard` | `components/chart-card.tsx` | Recharts line/bar charts from `ChartSpec` |
| `Pipeline`, `useElapsed`, `durationOf` | `components/orchestration.tsx` | 2D flow and timing helpers |
| `components/ui/*` | shadcn (Base UI) | Button, Tabs, Table, Input, Textarea, Badge, Card, Progress, Separator, Skeleton |

Interaction conventions: row action menus close on outside click and Escape; selectors navigate by URL (`router.push`); hover states use soft brand tints; focus-visible rings on interactive elements.

## 8. Responsive design

| Breakpoint | Behavior |
|---|---|
| < 640 px | Top navigation bar; single-column cards; 3D flow defaults to 2D; report action buttons stack full-width |
| ≥ 640 px (`sm`) | Two-column KPI grids; buttons side by side; taller flow scene |
| ≥ 768 px (`md`) | Dataset column visible in Recent Analyses |
| ≥ 1024 px (`lg`) | Fixed sidebar; flow details panel overlays the scene |
| ≥ 1280 px (`xl`) | Four-column KPI rows; Insights and Recommendations side by side |

## 9. UI states

| State | Where | Presentation |
|---|---|---|
| Loading | All pages | `Shimmer`/`PageSkeleton` placeholders (Overview: 2 table rows) |
| Empty | Overview, Activity, Reports | `EmptyState` with an action (e.g. "New analysis"); Reports: "No reports yet" |
| In progress | Activity, Overview table | Status badge with the current stage; pulsing live chip; running nodes animate |
| Completed | Activity, Reports | Green "Completed"; "Open report"; Supervisor Approved badge |
| Failed | Activity, Overview table | Red status; `friendlyError` explanation (rate limit, dataset cleared after restart, malformed AI output, missing API key); Run again |
| Error (API) | All pages | `ErrorNotice` ("Backend unavailable", "Report unavailable", "Could not load activity"); network failures read "Can't reach the backend API." |
