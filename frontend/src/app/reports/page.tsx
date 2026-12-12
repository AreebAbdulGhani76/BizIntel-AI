"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, ArrowRight, Calendar, Check, ChevronDown, Database, FileText, Lightbulb, Plus, RefreshCw, ShieldAlert, Target, TrendingUp } from "lucide-react";
import { ChartCard } from "@/components/chart-card";
import { ReportSummary } from "./report-summary";
import { FindingList } from "@/components/findings";
import {
  BulletList, EmptyState, ErrorNotice, KeyValueList, Label, PageSkeleton, Panel, PanelHeader, SectionHeader, StatTile, Tag,
} from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AGENT_LABELS, api, formatDate, formatNumber, type Analysis, type ChartSpec, type Recommendation, type ReportResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

const QUALITY_CHARTS = new Set(["missing_values", "outliers"]);

export default function ReportsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Reports />
    </Suspense>
  );
}

function Reports() {
  const params = useSearchParams();
  const router = useRouter();
  const [list, setList] = useState<Analysis[] | null>(null);
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.analyses().then((a) => { if (!cancelled) setList(a.filter((x) => x.has_report)); })
      .catch((e) => { if (!cancelled) setError(/fetch/i.test(e.message) ? "Can't reach the backend API." : e.message); });
    return () => { cancelled = true; };
  }, [refreshKey]);
  const selectedId = Number(params.get("id")) || list?.[0]?.id;
  const full = params.get("view") === "full";

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    api.report(selectedId)
      .then((r) => { if (!cancelled) { setData(r); setError(null); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setRefreshing(false); });
    return () => { cancelled = true; };
  }, [selectedId, refreshKey]);

  const current = data && data.analysis_id === selectedId ? data : null;
  const noReports = list !== null && list.length === 0 && !params.get("id");
  const hrefFor = (id: number, view?: "full") => `/reports?id=${id}${view ? "&view=full" : ""}`;

  return (
    <>
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">
            <FileText className="size-7" strokeWidth={2} />
          </div>
          <div>
            <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">Reports</h1>
            <p className="mt-0.5 text-[15px] text-ink-3">Business intelligence reports approved by the Supervisor.</p>
          </div>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 sm:w-auto">
          {list && list.length > 0 && (
            <label className="relative flex h-11 min-w-0 flex-1 items-center rounded-full border border-line bg-surface shadow-xs sm:w-[300px] sm:flex-none">
              <Calendar className="pointer-events-none absolute left-4 size-4 text-ink-2" />
              <span className="sr-only">Select report</span>
              <select value={selectedId ?? ""} onChange={(e) => router.push(hrefFor(Number(e.target.value)))}
                className="h-full w-full min-w-0 appearance-none truncate rounded-full bg-transparent pr-9 pl-11 text-[14px] font-medium text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring">
                {oldestFirst(list).map((a) => <option key={a.id} value={a.id}>#{a.id} · {formatDate(a.created_at)} · {a.objective.slice(0, 40)}{a.objective.length > 40 ? "…" : ""}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 size-4 text-ink-2" />
            </label>
          )}
          <button type="button" onClick={() => { setRefreshing(true); setRefreshKey((k) => k + 1); }}
            className="flex h-11 items-center gap-2 rounded-full border border-line bg-surface px-5 text-[14px] font-semibold text-brand shadow-xs transition-colors hover:bg-brand-soft/50">
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} /> Refresh
          </button>
        </div>
      </header>
      {error && !current && <ErrorNotice className="mb-6" title="Report unavailable" message={error} />}
      {noReports ? (
        <Panel>
          <EmptyState icon={FileText} title="No reports yet" description="Reports appear here once the Supervisor approves a completed analysis."
            action={<Button nativeButton={false} render={<Link href="/new" />}><Plus /> New analysis</Button>} />
        </Panel>
      ) : !current ? (!error && <PageSkeleton />) : full ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href={hrefFor(current.analysis_id)} className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-brand hover:text-brand-hover">
              <ArrowLeft className="size-4" /> Back to summary
            </Link>
            <Button variant="outline" nativeButton={false} render={<Link href={`/activity?id=${current.analysis_id}`} />}><Activity /> Agent activity</Button>
          </div>
          <ReportView data={current} />
        </div>
      ) : <ReportSummary data={current} fullHref={hrefFor(current.analysis_id, "full")} />}
    </>
  );
}

// --------------------------------------------------------------------------- report
function ReportView({ data }: { data: ReportResponse }) {
  const r = data.report;
  const hasFinancial = r.agents_used.includes("financial_analyst") && !!r.financial_metrics;
  const trendCharts = data.charts.filter((c) => !QUALITY_CHARTS.has(c.id));
  const qualityCharts = data.charts.filter((c) => QUALITY_CHARTS.has(c.id));
  const recs = r.strategy?.recommendations ?? [];

  return (
    <div className="space-y-6">
      <ReportHeader data={data} />

      <Tabs defaultValue="summary" className="gap-6">
        <div className="overflow-x-auto overflow-y-hidden border-b border-line">
          <TabsList variant="line" className="h-10 gap-5 p-0">
            {[
              ["summary", "Summary"],
              ["charts", `Charts & trends${trendCharts.length ? ` (${trendCharts.length})` : ""}`],
              ["quality", "Data quality"],
              ...(hasFinancial ? [["financial", "Financial"]] : []),
              ["strategy", `Strategy${recs.length ? ` (${recs.length})` : ""}`],
              ["findings", "Agent findings"],
            ].map(([v, label]) => (
              <TabsTrigger key={v} value={v}
                className="h-10 flex-none rounded-none px-0 text-sm text-ink-3 after:!-bottom-px data-active:text-ink">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="summary" className="space-y-6"><SummaryTab data={data} /></TabsContent>
        <TabsContent value="charts"><ChartsTab charts={trendCharts} /></TabsContent>
        <TabsContent value="quality"><QualityTab data={data} charts={qualityCharts} /></TabsContent>
        {hasFinancial && <TabsContent value="financial"><FinancialTab data={data} /></TabsContent>}
        <TabsContent value="strategy"><StrategyTab data={data} /></TabsContent>
        <TabsContent value="findings"><FindingsTab data={data} /></TabsContent>
      </Tabs>
    </div>
  );
}

function ReportHeader({ data }: { data: ReportResponse }) {
  const r = data.report;
  return (
    <Panel className="px-6 py-6">
      <div className="flex flex-wrap items-center gap-2">
        <Tag tone="ok" icon={Check}>{r.approved ? "Supervisor approved" : "Approved with notes"}</Tag>
        <Tag tone="neutral" className="capitalize">{r.dataset_type}</Tag>
        {r.revisions > 0 && <Tag tone="warn">{r.revisions} revision cycle</Tag>}
      </div>
      <h2 className="mt-3 text-[22px] font-semibold leading-tight tracking-[-0.015em] text-ink">{r.title}</h2>
      <p className="mt-2 max-w-4xl text-[15px] leading-relaxed text-ink-3"><span className="font-medium text-ink-2">Objective: </span>{r.objective}</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-line pt-4 text-[13px] text-ink-3">
        <span className="flex items-center gap-1.5"><Database className="size-3.5" />{r.dataset_overview.filename}</span>
        <span className="flex items-center gap-1.5"><Calendar className="size-3.5" />{formatDate(data.created_at)}</span>
        <span>Analysis #{data.analysis_id}</span>
        <span>Agents: {r.agents_used.map((a) => AGENT_LABELS[a] ?? a).join(" · ")}</span>
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- tabs
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;
const PRIORITY_TONE = { high: "bad", medium: "warn", low: "neutral" } as const;

function SummaryTab({ data }: { data: ReportResponse }) {
  const r = data.report;
  const topRecs = [...(r.strategy?.recommendations ?? [])].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]).slice(0, 3);
  return (
    <>
      <Panel>
        <PanelHeader icon={FileText} title="Executive summary" />
        <p className="px-5 py-5 text-[15px] leading-[1.7] text-ink-2">{r.executive_summary}</p>
      </Panel>

      {r.kpis.length > 0 && (
        <section>
          <SectionHeader title="Key metrics" description="Copied from computed results; no estimates" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {r.kpis.map((k) => <StatTile key={k.label} label={k.label} value={<span className="text-2xl">{k.value}</span>} hint={k.context ?? undefined} />)}
          </div>
        </section>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel>
          <PanelHeader icon={TrendingUp} title="Business insights" description="Key trends identified across the analysis" />
          <div className="px-5 py-5">
            {r.key_trends.length ? <BulletList items={r.key_trends} /> : <p className="text-sm text-ink-3">No trends reported.</p>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader icon={Target} title="Priority recommendations" description="Highest-priority actions from the strategist" />
          <div className="px-5 py-5">
            {topRecs.length ? (
              <ul className="divide-y divide-line">
                {topRecs.map((rec) => (
                  <li key={rec.title} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm font-medium text-ink">{rec.title}</div>
                      <Tag tone={PRIORITY_TONE[rec.priority]} className="capitalize">{rec.priority}</Tag>
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-ink-3">{rec.action}</p>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-3">The Business Strategist was not selected for this analysis.</p>}
          </div>
        </Panel>
      </div>
    </>
  );
}

function ChartsTab({ charts }: { charts: ChartSpec[] }) {
  if (!charts.length) return <Panel><EmptyState icon={TrendingUp} title="No charts for this report" description="The selected agents did not produce chartable results (for example, no date or category columns)." /></Panel>;
  const financial = charts.filter((c) => c.agent === "financial_analyst");
  const other = charts.filter((c) => c.agent !== "financial_analyst");
  return (
    <div className="space-y-8">
      {financial.length > 0 && (
        <section>
          <SectionHeader title="Financial performance" description="Computed by the Financial Analyst" />
          <div className="grid gap-6 lg:grid-cols-2">{financial.map((c) => <ChartCard key={c.id} chart={c} />)}</div>
        </section>
      )}
      {other.length > 0 && (
        <section>
          <SectionHeader title="Trends and distributions" description="Computed by the Data Analyst" />
          <div className="grid gap-6 lg:grid-cols-2">{other.map((c) => <ChartCard key={c.id} chart={c} />)}</div>
        </section>
      )}
    </div>
  );
}

function QualityTab({ data, charts }: { data: ReportResponse; charts: ChartSpec[] }) {
  const r = data.report;
  const ov = r.dataset_overview;
  const mv = r.data_quality.missing_values;
  const dup = r.data_quality.duplicates;
  const out = r.data_quality.outliers;
  const ranQuality = !!(mv || dup || out);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Rows" value={(ov.rows as number).toLocaleString()} />
        <StatTile label="Columns" value={ov.columns} hint={Object.entries(ov.column_types).map(([k, v]) => `${v} ${k}`).join(" · ")} />
        <StatTile label="Missing cells" value={formatNumber(ov.missing_cells)} hint={mv ? `${mv.missing_cell_pct}% of all cells` : undefined} />
        <StatTile label="Date range" value={<span className="text-base">{ov.date_range ? `${ov.date_range[0]} → ${ov.date_range[1]}` : "No date column"}</span>} />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel>
          <PanelHeader icon={AlertTriangle} title="Data quality notes" description="From the Supervisor's final report" />
          <div className="px-5 py-5">
            {r.data_quality_notes.length ? <BulletList items={r.data_quality_notes} /> : <p className="text-sm text-ink-3">No data quality issues noted.</p>}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Quality checks" description={ranQuality ? "Computed by the Data Analyst" : undefined} />
          <div className="px-5 py-3">
            {!ranQuality ? (
              <p className="py-2 text-sm text-ink-3">The Data Analyst was not selected for this analysis, so detailed quality checks did not run. Overview figures above come from dataset profiling.</p>
            ) : (
              <KeyValueList rows={[
                ...(mv ? [
                  { k: "Missing cells", v: `${formatNumber(mv.total_missing_cells)} (${mv.missing_cell_pct}%)` },
                  { k: "Rows with missing values", v: formatNumber(mv.rows_with_any_missing) },
                  { k: "Complete columns", v: `${mv.complete_columns} of ${ov.columns}` },
                ] : []),
                ...(dup ? [{ k: "Duplicate rows", v: `${formatNumber(dup.duplicate_rows)} (${dup.duplicate_pct}%)` }] : []),
                ...(out?.columns ? [{ k: "Columns with outliers", v: `${out.columns.length} (${out.method})` }] : []),
              ]} />
            )}
          </div>
        </Panel>
      </div>

      {(mv?.columns_with_missing?.length > 0 || out?.columns?.length > 0) && (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          {mv?.columns_with_missing?.length > 0 && (
            <MiniTable title="Missing values by column" head={["Column", "Missing", "%"]}
              rows={mv.columns_with_missing.map((c: any) => [c.column, formatNumber(c.missing), `${c.missing_pct}%`])} />
          )}
          {out?.columns?.length > 0 && (
            <MiniTable title="Outliers by column" head={["Column", "Outliers", "%"]}
              rows={out.columns.map((c: any) => [c.column, formatNumber(c.outliers), `${c.outlier_pct}%`])} />
          )}
        </div>
      )}

      {charts.length > 0 && <div className="grid gap-6 lg:grid-cols-2">{charts.map((c) => <ChartCard key={c.id} chart={c} />)}</div>}
    </div>
  );
}

function MiniTable({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <Panel>
      <PanelHeader title={title} />
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-[13px] text-ink-3">
            {head.map((h, i) => <th key={h} className={cn("px-5 py-2.5 font-medium", i === 0 ? "text-left" : "text-right")}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className={cn("px-5 py-2.5", j === 0 ? "text-ink" : "text-right tabular-nums text-ink-2")}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

const METRIC_LABELS: Record<string, string> = {
  total_revenue: "Total revenue", total_expense: "Total expense", total_profit: "Total profit",
  average_revenue_per_record: "Average revenue per record", average_expense_per_record: "Average expense per record",
  average_profit_per_record: "Average profit per record", profit_margin_pct: "Profit margin", expense_ratio_pct: "Expense ratio",
  loss_making_records: "Loss-making records",
};

function FinancialTab({ data }: { data: ReportResponse }) {
  const r = data.report;
  const fm = r.financial_metrics ?? {};
  const metrics = Object.entries(fm).filter(([, v]) => typeof v === "number");
  const mapping = Object.entries(fm.column_mapping ?? {});
  const cannot: string[] = fm.cannot_calculate ?? [];
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <Panel>
          <PanelHeader icon={TrendingUp} title="Financial insights" />
          <div className="px-5 py-5">
            {r.financial_insights.length ? <BulletList items={r.financial_insights} /> : <p className="text-sm text-ink-3">No financial insights reported.</p>}
          </div>
        </Panel>
        {cannot.length > 0 && (
          <Panel>
            <PanelHeader icon={AlertTriangle} title="Metrics that could not be calculated" description="Required columns are not present in this dataset" />
            <ul className="divide-y divide-line px-5 py-2">
              {cannot.map((c) => {
                const [metric, reason] = c.split(/:\s(.+)/);
                return (
                  <li key={c} className="py-2.5 text-sm">
                    <span className="font-medium text-ink">{METRIC_LABELS[metric] ?? metric.replace(/_/g, " ")}</span>
                    <span className="text-ink-3"> · {reason ?? ""}</span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </div>
      <div className="space-y-6">
        <Panel>
          <PanelHeader title="Computed metrics" description="Calculated in Pandas by the Financial Analyst" />
          <div className="px-5 py-3">
            <KeyValueList rows={metrics.map(([k, v]) => ({
              k: METRIC_LABELS[k] ?? k.replace(/_/g, " "),
              v: k.endsWith("_pct") ? `${v}%` : (v as number).toLocaleString(undefined, { maximumFractionDigits: 2 }),
            }))} />
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Column mapping" description="Which dataset columns each metric used" />
          <div className="px-5 py-3">
            <KeyValueList rows={mapping.map(([k, v]) => ({ k: <span className="capitalize">{k}</span>, v: (v as string) ?? "Not found", muted: !v }))} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

function StrategyTab({ data }: { data: ReportResponse }) {
  const s = data.report.strategy;
  if (!s) return <Panel><EmptyState icon={Lightbulb} title="No strategy for this report" description="The Supervisor did not select the Business Strategist for this analysis." /></Panel>;
  const recs = [...s.recommendations].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
  return (
    <div className="space-y-6">
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel>
          <PanelHeader icon={Lightbulb} title="Opportunities" description={`${s.opportunities.length} identified`} />
          <div className="px-5 py-5"><FindingList items={s.opportunities} showEvidence={false} /></div>
        </Panel>
        <Panel>
          <PanelHeader icon={ShieldAlert} title="Risks" description={`${s.risks.length} identified`} />
          <div className="px-5 py-5"><FindingList items={s.risks} showEvidence={false} /></div>
        </Panel>
      </div>
      <Panel>
        <PanelHeader icon={Target} title="Recommendations" description="Ordered by priority. Each links to the analyst findings that support it." />
        <ol className="divide-y divide-line">
          {recs.map((rec, i) => <RecommendationRow key={rec.title} rec={rec} index={i + 1} />)}
        </ol>
      </Panel>
    </div>
  );
}

function RecommendationRow({ rec, index }: { rec: Recommendation; index: number }) {
  const verified = new Set(rec.linked_findings_verified ?? []);
  return (
    <li className="grid gap-4 px-5 py-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="flex gap-3.5">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[13px] font-semibold text-ink-2">{index}</div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-ink">{rec.title}</h3>
            <Tag tone={PRIORITY_TONE[rec.priority]} className="capitalize">{rec.priority} priority</Tag>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{rec.action}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-3">{rec.rationale}</p>
        </div>
      </div>
      <div className="space-y-3 lg:border-l lg:border-line lg:pl-5">
        <div>
          <Label className="mb-1">Expected impact</Label>
          <p className="text-sm leading-relaxed text-ink-2">{rec.expected_impact}</p>
        </div>
        {rec.supporting_findings.length > 0 && (
          <div>
            <Label className="mb-1.5">Supporting findings</Label>
            <ul className="space-y-1">
              {rec.supporting_findings.map((f) => (
                <li key={f} className="flex items-start gap-1.5 text-[13px] text-ink-2" title={verified.has(f) ? "Matches an analyst finding" : "Not matched to an analyst finding title"}>
                  <ArrowRight className={cn("mt-0.5 size-3.5 shrink-0", verified.has(f) ? "text-brand" : "text-ink-4")} />
                  <span className={verified.has(f) ? "" : "text-ink-3"}>{f}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </li>
  );
}

function FindingsTab({ data }: { data: ReportResponse }) {
  const r = data.report;
  return (
    <div className="space-y-6">
      {Object.entries(r.agent_findings).map(([agent, f]) => (
        <Panel key={agent}>
          <PanelHeader title={AGENT_LABELS[agent] ?? agent} description={`${f.findings.length} findings · approved in Supervisor review`} />
          <div className="space-y-5 px-5 py-5">
            <p className="text-sm leading-relaxed text-ink">{f.summary}</p>
            <FindingList items={f.findings} />
            {f.limitations?.length > 0 && (
              <div className="rounded-lg bg-surface-muted px-4 py-3">
                <Label className="mb-1.5">Limitations</Label>
                <BulletList items={f.limitations} />
              </div>
            )}
          </div>
        </Panel>
      ))}
      <Panel>
        <PanelHeader title="Supervisor final review" />
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-5">
          <p className="max-w-4xl text-sm leading-relaxed text-ink-2">{r.final_review_notes}</p>
          <Button variant="outline" nativeButton={false} render={<Link href={`/activity?id=${data.analysis_id}`} />}>Execution trace <ArrowRight /></Button>
        </div>
      </Panel>
    </div>
  );
}

/** Dropdown order: oldest analysis at the top, newest at the bottom (numbers come from the DB sequence). */
function oldestFirst(list: Analysis[]): Analysis[] {
  return [...list].sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at) || x.id - y.id);
}
