"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity, AlertTriangle, ArrowRight, ArrowUp, BarChart3, CheckCircle2, Database, FileBarChart, FileText, History, Lightbulb,
  MoreHorizontal, PieChart, Play, Plus, Star, TrendingUp, Wallet, Zap,
} from "lucide-react";
import { EmptyState, ErrorNotice, Shimmer, StatusBadge } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { api, formatDate, formatNumber, friendlyError, type Analysis, type ChartSpec, type Dataset, type ReportResponse, type Stats } from "@/lib/api";
import { cn } from "@/lib/utils";

const DAY = 24 * 60 * 60 * 1000;

export default function OverviewPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [analyses, setAnalyses] = useState<Analysis[] | null>(null);
  const [datasets, setDatasets] = useState<Dataset[] | null>(null);
  const [latest, setLatest] = useState<ReportResponse | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);

  useEffect(() => {
    Promise.all([api.stats(), api.analyses(), api.datasets()])
      .then(([s, a, d]) => {
        setStats(s); setAnalyses(a); setDatasets(d); setFetchedAt(Date.now());
        const done = a.find((x) => x.has_report);
        if (done) api.report(done.id).then(setLatest).catch(() => setLatest(null));
        else setLatest(null);
      })
      .catch((e) => {
        setError(/fetch/i.test(e.message) ? "Can't reach the backend API at localhost:8010. Make sure it is running." : e.message);
        setLatest(null);
      });
  }, []);

  const times = (items: { created_at: string }[] | null) => items?.map((x) => Date.parse(x.created_at)) ?? null;
  const byStatus = (s: string) => analyses ? analyses.filter((a) => a.status === s) : null;

  return (
    <>
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">
            <Activity className="size-7" strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">Overview</h1>
            <p className="mt-0.5 text-[15px] text-ink-3">Your AI business intelligence command center</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button size="lg" nativeButton={false} render={<Link href="/new" />} className="shadow-[0_8px_20px_-8px_rgba(79,70,229,0.8)]"><Zap /> New Analysis</Button>
          <Button size="lg" variant="outline" nativeButton={false} render={<Link href="/reports" />}><FileText /> View Reports</Button>
        </div>
      </header>

      {error && <ErrorNotice className="mb-6" title="Backend unavailable" message={error} />}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Datasets Uploaded" value={stats?.datasets} icon={Database} color="#6d5dfc" iconBg="bg-[#efedff]" times={times(datasets)} now={fetchedAt} />
        <KpiCard label="Analyses Run" value={stats?.analyses} icon={Play} color="#2f7cf6" iconBg="bg-[#e8f1ff]" times={times(analyses)} now={fetchedAt} />
        <KpiCard label="Completed" value={stats?.completed} icon={CheckCircle2} color="#16a34a" iconBg="bg-[#e7f8ee]" times={times(byStatus("completed"))} now={fetchedAt} />
        <KpiCard label="Failed" value={stats?.failed} icon={AlertTriangle} color="#e11d48" iconBg="bg-[#ffe8ec]" times={times(byStatus("failed"))} now={fetchedAt} negative />
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <RecentAnalyses analyses={analyses} />
        <LatestInsights latest={latest} />
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- KPI cards
function KpiCard({ label, value, icon: Icon, color, iconBg, times, now, negative }: {
  label: string; value: number | undefined; icon: React.ElementType; color: string; iconBg: string;
  times: number[] | null; now: number; negative?: boolean;
}) {
  // Real activity only: items created in the last 24 hours, and a cumulative count over time.
  const recent = times ? times.filter((t) => now - t < DAY).length : null;
  return (
    <div className="relative flex min-w-0 items-start gap-3 overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_16px_-8px_rgba(16,24,40,0.08)]">
      <div className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl", iconBg)} style={{ color }}>
        <Icon className="size-6" strokeWidth={2.2} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="whitespace-nowrap text-[15px] font-semibold text-ink">{label}</div>
        <div className="mt-1.5 text-[32px] font-bold leading-none tracking-[-0.02em] text-ink tabular-nums">
          {value ?? <Shimmer className="h-8 w-12" />}
        </div>
        <div className="mt-2.5 h-5 text-[13px]">
          {recent !== null && (recent > 0 ? (
            <span className={cn("inline-flex items-center gap-1 font-medium", negative ? "text-bad" : "text-ok")}>
              <ArrowUp className="size-3.5" strokeWidth={2.6} />+{recent} <span className="font-normal text-ink-3">in last 24h</span>
            </span>
          ) : <span className="text-ink-3">None in last 24h</span>)}
        </div>
      </div>
      <Sparkline times={times} color={color} />
    </div>
  );
}

function Sparkline({ times, color }: { times: number[] | null; color: string }) {
  const id = useId();
  if (!times || times.length < 2) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const t0 = sorted[0], t1 = sorted[sorted.length - 1] || t0 + 1;
  const W = 96, H = 48, n = sorted.length;
  const pts = sorted.map((t, i) => [((t - t0) / (t1 - t0 || 1)) * W, H - 4 - ((i + 1) / n) * (H - 10)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute right-5 bottom-5 h-12 w-[96px] overflow-visible" role="img"
      aria-label={`Cumulative count over time, ${n} items`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// --------------------------------------------------------------------------- recent analyses
function PanelTitle({ icon: Icon, title, description, action }: { icon: React.ElementType; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Icon className="size-[22px]" /></div>
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          <p className="truncate text-[13px] text-ink-3">{description}</p>
        </div>
      </div>
      {action}
    </div>
  );
}

const CARD = "min-w-0 rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_16px_-8px_rgba(16,24,40,0.08)]";

/** The 2 newest analyses by start time. */
function latestTwo(analyses: Analysis[]): Analysis[] {
  return [...analyses].sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at) || y.id - x.id).slice(0, 2);
}

function RecentAnalyses({ analyses }: { analyses: Analysis[] | null }) {
  return (
    <section className={CARD}>
      <PanelTitle icon={History} title="Recent Analyses" description="Your 2 most recent analyses" />
      {!analyses ? (
        <div className="space-y-3 px-6 pb-6">{[0, 1].map((i) => <Shimmer key={i} className="h-11" />)}</div>
      ) : analyses.length === 0 ? (
        <EmptyState icon={FileBarChart} title="No analyses yet" description="Upload a CSV or try a sample dataset to run your first analysis."
          action={<Button nativeButton={false} render={<Link href="/new" />}><Plus /> New analysis</Button>} />
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[560px] table-fixed text-[14px]">
            <thead>
              <tr className="border-y border-line bg-surface-muted text-left text-[13px] text-ink-3">
                <th className="py-3 pr-3 pl-6 font-medium">Objective</th>
                <th className="hidden w-[150px] px-3 py-3 font-medium md:table-cell">Dataset</th>
                <th className="w-[128px] px-3 py-3 font-medium">Started</th>
                <th className="w-[128px] px-3 py-3 font-medium">Status</th>
                <th className="w-[72px] py-3 pr-6 pl-3 text-center font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {latestTwo(analyses).map((a) => {
                const href = a.has_report ? `/reports?id=${a.id}` : `/activity?id=${a.id}`;
                return (
                  <tr key={a.id} className="transition-colors hover:bg-surface-muted">
                    <td className="py-3 pr-3 pl-6">
                      <Link href={href} className="flex min-w-0 items-center gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft/70 text-brand"><FileText className="size-4" /></span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ink" title={a.objective}>{a.objective}</span>
                          {a.status === "failed" && <span className="block truncate text-[12px] text-bad">{friendlyError(a.supervisor_plan?.error)}</span>}
                        </span>
                      </Link>
                    </td>
                    <td className="hidden truncate px-3 py-3 text-ink-2 md:table-cell">{a.dataset_filename}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-ink-2">{formatDate(a.created_at)}</td>
                    <td className="px-3 py-3"><StatusBadge status={a.status} /></td>
                    <td className="py-3 pr-6 pl-3 text-center"><RowMenu a={a} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RowMenu({ a }: { a: Analysis }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative inline-block">
      <button type="button" aria-label={`Actions for analysis ${a.id}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="flex size-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-surface-sunken hover:text-ink">
        <MoreHorizontal className="size-5" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-20 mt-1 w-48 overflow-hidden rounded-xl border border-line bg-surface p-1 text-left text-[13px] shadow-md">
          {a.has_report && (
            <Link role="menuitem" href={`/reports?id=${a.id}`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-ink hover:bg-surface-sunken">
              <FileText className="size-4 text-ink-3" /> Open report
            </Link>
          )}
          <Link role="menuitem" href={`/activity?id=${a.id}`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-ink hover:bg-surface-sunken">
            <Activity className="size-4 text-ink-3" /> View agent activity
          </Link>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- latest insights
const KPI_ICONS = [Wallet, BarChart3, PieChart];
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

/** Picks a real category breakdown from the report (segment first, then distribution). */
function pickBreakdown(charts: ChartSpec[]): ChartSpec | null {
  const ok = (c: ChartSpec) => c.type === "bar" && c.series.length === 1 && c.data.length >= 2 && c.data.length <= 8;
  return charts.find((c) => c.id.startsWith("seg_") && ok(c)) ?? charts.find((c) => c.id.startsWith("dist_") && ok(c)) ?? null;
}

function LatestInsights({ latest }: { latest: ReportResponse | null | undefined }) {
  if (latest === undefined) return <Shimmer className="h-[560px] rounded-2xl" />;
  if (latest === null) {
    return (
      <section className={CARD}>
        <PanelTitle icon={Lightbulb} title="Latest Insights" description="Key findings from your recent analysis" />
        <EmptyState icon={Lightbulb} title="No reports yet" description="Insights from your most recent approved report will appear here." />
      </section>
    );
  }
  const r = latest.report;
  const recs = [...(r.strategy?.recommendations ?? [])].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]).slice(0, 3);
  const chart = pickBreakdown(latest.charts);
  return (
    <section className={cn(CARD, "flex flex-col")}>
      <PanelTitle icon={Lightbulb} title="Latest Insights" description="Key findings from your recent analysis"
        action={<Button nativeButton={false} render={<Link href={`/reports?id=${latest.analysis_id}`} />} className="shrink-0">Open Report <ArrowRight /></Button>} />
      <div className="space-y-5 px-6 pb-6">
        <div>
          <div className="flex items-start gap-2.5">
            <TrendingUp className="mt-0.5 size-5 shrink-0 text-ok" strokeWidth={2.4} />
            <h3 className="text-[16px] font-semibold leading-snug text-ink">{r.title}</h3>
          </div>
          <p className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-ink-2">{r.executive_summary}</p>
          <p className="mt-1.5 text-[12px] text-ink-4">{r.dataset_overview.filename} · {formatDate(latest.created_at)}</p>
        </div>

        {r.kpis.length > 0 && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            {r.kpis.slice(0, 3).map((k, i) => {
              const Icon = KPI_ICONS[i];
              return (
                <div key={k.label} className="flex min-w-0 items-start gap-2.5 rounded-xl border border-line bg-surface-muted p-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><Icon className="size-4" /></span>
                  <div className="min-w-0">
                    <div className="line-clamp-2 text-[12px] leading-tight text-ink-3" title={k.label}>{k.label}</div>
                    <div className="mt-1 text-[14px] font-bold leading-tight text-ink tabular-nums">{k.value}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {chart && <BreakdownChart chart={chart} />}

        {recs.length > 0 && (
          <div className="rounded-xl bg-brand-soft/60 p-4">
            <div className="mb-2.5 flex items-center gap-2 text-[14px] font-semibold text-brand"><Star className="size-4 fill-current" /> Top Recommendations</div>
            <ul className="space-y-2">
              {recs.map((rec) => (
                <li key={rec.title} className="flex items-start gap-2 text-[13px] text-ink-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 fill-ok text-white" />
                  <span>{rec.title}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function BreakdownChart({ chart }: { chart: ChartSpec }) {
  // Prefer the backend's computed share of total (share_pct) when present; otherwise plot the raw value.
  const useShare = chart.data.every((d) => typeof d.share_pct === "number");
  const key = useShare ? "share_pct" : chart.series[0].key;
  const data = [...chart.data].sort((x, y) => Number(y[key]) - Number(x[key]));
  const max = Math.max(...data.map((d) => Number(d[key]) || 0));
  const fmt = (v: unknown) => (useShare ? `${Number(v).toFixed(2)}%` : formatNumber(v));
  const title = chart.title.replace(/_/g, " ").replace(/^(\w+) by (.+)$/i, (_, m, by) => useShare ? `${m} share by ${by}` : `${m} by ${by}`);
  return (
    <div>
      <h4 className="mb-2 text-[15px] font-semibold text-ink first-letter:uppercase">{title}</h4>
      <div className="h-[210px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 22, right: 4, bottom: 0, left: -6 }}>
            <defs>
              <linearGradient id="breakdownFill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#7c6dff" />
                <stop offset="100%" stopColor="#4f46e5" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#efeff1" />
            <XAxis dataKey={chart.xKey} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "#3f3f46" }} interval={0} />
            <YAxis type="number" domain={[0, Math.ceil(max * 1.15)]} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#a1a1aa" }}
              tickFormatter={(v) => (useShare ? `${v}%` : formatNumber(v))} width={44} />
            <Tooltip cursor={{ fill: "#f4f4f5" }}
              formatter={(_v, _n, item: any) => [`${formatNumber(item.payload[chart.series[0].key])}${useShare ? ` (${item.payload.share_pct}%)` : ""}`, chart.series[0].label]}
              contentStyle={{ borderRadius: 10, border: "1px solid #e7e7ea", fontSize: 12, boxShadow: "0 4px 12px rgba(0,0,0,0.06)" }} />
            <Bar dataKey={key} fill="url(#breakdownFill)" radius={[6, 6, 0, 0]} maxBarSize={52} isAnimationActive={false}>
              <LabelList dataKey={key} position="top" formatter={fmt} style={{ fontSize: 12, fontWeight: 600, fill: "#18181b" }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-[12px] text-ink-4">Computed from the dataset by the {chart.agent === "financial_analyst" ? "Financial" : "Data"} Analyst</p>
    </div>
  );
}
