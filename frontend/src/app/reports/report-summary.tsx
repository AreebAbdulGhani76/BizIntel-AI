"use client";
/**
 * Simple report summary for the Reports page: header, 4 KPIs, key insights, recommendations.
 * Every value is read from the stored report (GET /api/analyses/{id}/report); nothing is hardcoded.
 */
import Link from "next/link";
import { useState } from "react";
import {
  AlertCircle, ArrowRight, BarChart3, Download, Loader2, Calendar, CheckCircle2, FileText, Lightbulb, PieChart, Sparkles, Star, TrendingUp, Users, Wallet,
} from "lucide-react";
import { AGENT_LABELS, API_URL, type ReportResponse } from "@/lib/api";
import { cn } from "@/lib/utils";

const CARD = "rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_16px_-8px_rgba(16,24,40,0.08)]";

export function ReportSummary({ data, fullHref }: { data: ReportResponse; fullHref: string }) {
  return (
    <div className="space-y-7">
      <SummaryHeader data={data} fullHref={fullHref} />
      <Overview data={data} />
      <div className="grid items-stretch gap-6 xl:grid-cols-2">
        <KeyInsights data={data} fullHref={fullHref} />
        <Recommendations data={data} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ header
function SummaryHeader({ data, fullHref }: { data: ReportResponse; fullHref: string }) {
  const r = data.report;
  const d = new Date(data.created_at);
  const date = d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return (
    <section className={cn(CARD, "relative overflow-hidden px-6 py-6 sm:px-8")}>
      <ReportArt />
      <div className="relative max-w-[920px]">
        <div className="flex flex-wrap items-center gap-2">
          <CheckCircle2 className="size-6 fill-ok text-white" />
          <span className="rounded-full bg-ok-soft px-3 py-1 text-[13px] font-semibold text-ok">
            {r.approved ? "Supervisor Approved" : "Approved with notes"}
          </span>
          <span className="rounded-full bg-brand-soft px-3 py-1 text-[13px] font-medium capitalize text-brand">{r.dataset_type}</span>
        </div>
        <h2 className="mt-4 text-[24px] font-bold leading-tight tracking-[-0.02em] text-ink">{r.title}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">Objective: “{r.objective}”</p>
      </div>
      <div className="relative mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 text-[14px] text-ink-2">
          <span className="flex items-center gap-2"><Calendar className="size-4 text-ink-3" />{date} <span className="text-ink-4">•</span> {time}</span>
          <span className="flex items-center gap-2"><BarChart3 className="size-4 text-ink-3" />Analysis #{data.analysis_id}</span>
          <span className="flex items-center gap-2"><FileText className="size-4 text-ink-3" />{r.dataset_overview.filename}</span>
          <span className="flex items-center gap-2"><Sparkles className="size-4 text-brand" />Agents: {r.agents_used.map((a) => AGENT_LABELS[a] ?? a).join(", ")}</span>
        </div>
        <ReportActions analysisId={data.analysis_id} fullHref={fullHref} />
      </div>
    </section>
  );
}

const ACTION_BTN =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold transition-all duration-200 " +
  "focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-wait";

/** View Full Report (primary) and Download PDF (secondary). Buttons stack full-width on small screens. */
function ReportActions({ analysisId, fullHref }: { analysisId: number; fullHref: string }) {
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setState("loading");
    setError(null);
    try {
      // Generated on the server from the stored, approved report.
      const res = await fetch(`${API_URL}/api/analyses/${analysisId}/report.pdf`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail ?? `The server could not generate the PDF (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      if (blob.type !== "application/pdf") throw new Error("The server did not return a PDF file.");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bizintel-report-${analysisId}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setState("idle");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(/fetch/i.test(msg) ? "Can't reach the backend API. Check that it is running and try again." : msg);
      setState("error");
    }
  }

  const loading = state === "loading";
  return (
    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-end">
      <div className="flex flex-col gap-3 sm:flex-row">
        <Link href={fullHref}
          className={cn(ACTION_BTN, "bg-gradient-to-r from-brand to-[#6d5dfc] text-white shadow-[0_8px_20px_-8px_rgba(79,70,229,0.8)] hover:-translate-y-px hover:shadow-[0_12px_24px_-10px_rgba(79,70,229,0.9)] hover:brightness-110")}>
          <FileText className="size-4" /> View Full Report <ArrowRight className="size-4" />
        </Link>
        <button type="button" onClick={download} disabled={loading} aria-busy={loading}
          className={cn(ACTION_BTN, "border border-brand/25 bg-white text-brand shadow-[0_6px_16px_-10px_rgba(79,70,229,0.45)] hover:-translate-y-px hover:border-brand/45 hover:bg-brand-soft/60 disabled:translate-y-0 disabled:opacity-80")}>
          {loading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
          {loading ? "Generating PDF..." : "Download PDF"}
        </button>
      </div>
      {state === "error" && error && (
        <p role="alert" className="flex max-w-[380px] items-start gap-1.5 text-[12.5px] leading-snug text-bad sm:text-right">
          <AlertCircle className="mt-px size-3.5 shrink-0" /> <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** Soft illustration behind the header action (decorative, hidden from assistive tech). */
function ReportArt() {
  return (
    <svg className="pointer-events-none absolute top-4 right-6 hidden h-[150px] w-[230px] lg:block" viewBox="0 0 230 150" aria-hidden>
      <rect x="10" y="22" width="120" height="110" rx="12" fill="#f1f0ff" transform="rotate(-6 70 77)" />
      <rect x="22" y="40" width="70" height="7" rx="3.5" fill="#dedbff" transform="rotate(-6 70 77)" />
      <rect x="22" y="56" width="86" height="7" rx="3.5" fill="#e6e4ff" transform="rotate(-6 70 77)" />
      <rect x="22" y="72" width="60" height="7" rx="3.5" fill="#e6e4ff" transform="rotate(-6 70 77)" />
      <rect x="95" y="8" width="125" height="104" rx="14" fill="#ffffff" stroke="#e4e2ff" />
      <rect x="110" y="22" width="95" height="64" rx="10" fill="#eef0ff" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={122 + i * 19} y={70 - [18, 30, 24, 40][i]} width="11" height={[18, 30, 24, 40][i]} rx="3" fill={i === 3 ? "#6d5dfc" : "#a99dff"} />
      ))}
      <rect x="110" y="94" width="60" height="6" rx="3" fill="#e6e4ff" />
    </svg>
  );
}

// ------------------------------------------------------------------------------------------ overview
const TONES = [
  { fg: "#5b4ff0", bg: "#efedff" },
  { fg: "#16a34a", bg: "#e7f8ee" },
  { fg: "#2f7cf6", bg: "#e8f1ff" },
  { fg: "#e11d48", bg: "#ffe8ec" },
];

/** Picks an icon from the KPI's own label. */
function kpiIcon(label: string): React.ElementType {
  const l = label.toLowerCase();
  if (/margin|rate|ratio|share|%|percent/.test(l)) return PieChart;
  if (/profit|growth|increase/.test(l)) return TrendingUp;
  if (/customer|user|client|member/.test(l)) return Users;
  if (/revenue|sales|expense|cost|spend|price|income/.test(l)) return Wallet;
  return BarChart3;
}

function Overview({ data }: { data: ReportResponse }) {
  // The KPIs are the ones the Supervisor reported for this dataset, so they only cover metrics the data supports.
  const kpis = data.report.kpis.slice(0, 4);
  return (
    <section>
      <div className="mb-4 flex items-center gap-3">
        <BarChart3 className="size-7 text-brand" strokeWidth={2.2} />
        <div>
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">Report Overview</h3>
          <p className="text-[13px] text-ink-3">Key highlights from your analysis at a glance.</p>
        </div>
      </div>
      {kpis.length === 0 ? (
        <p className={cn(CARD, "px-6 py-5 text-sm text-ink-3")}>This report has no headline metrics.</p>
      ) : (
        <div className={cn("grid gap-4 sm:grid-cols-2", kpis.length >= 4 ? "xl:grid-cols-4" : kpis.length === 3 ? "xl:grid-cols-3" : "")}>
          {kpis.map((k, i) => {
            const tone = TONES[i % TONES.length];
            const Icon = kpiIcon(k.label);
            return (
              <div key={k.label} className={cn(CARD, "relative flex min-w-0 items-start gap-4 overflow-hidden p-5")}>
                <svg className="pointer-events-none absolute right-0 bottom-0 left-0 h-14 w-full" viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden>
                  <path d="M0 44 C 60 26, 120 50, 180 30 S 270 14, 300 22 L300 56 L0 56 Z" fill={tone.fg} opacity="0.06" />
                </svg>
                <div className="relative flex size-12 shrink-0 items-center justify-center rounded-full" style={{ background: tone.bg, color: tone.fg }}>
                  <Icon className="size-6" strokeWidth={2.2} />
                </div>
                <div className="relative min-w-0">
                  <div className="text-[14px] text-ink-2">{k.label}</div>
                  <div className="mt-1 text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink tabular-nums [overflow-wrap:anywhere]">{k.value}</div>
                  {k.context && <div className="mt-1 text-[12px] text-ink-3">{k.context}</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------ insights
function KeyInsights({ data, fullHref }: { data: ReportResponse; fullHref: string }) {
  const r = data.report;
  // Key trends first; fall back to financial insights, then to analyst finding titles.
  const insights = (r.key_trends.length ? r.key_trends
    : r.financial_insights.length ? r.financial_insights
    : Object.values(r.agent_findings).flatMap((f) => f.findings.map((x) => `${x.title}: ${x.detail}`))).slice(0, 4);
  return (
    <section className={cn(CARD, "p-6 sm:p-7")}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Lightbulb className="mt-0.5 size-7 shrink-0 text-brand" strokeWidth={2} />
          <div>
            <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">Key Insights</h3>
            <p className="text-[13px] text-ink-3">Important findings from this analysis.</p>
          </div>
        </div>
        <Link href={fullHref} className="flex shrink-0 items-center gap-1.5 rounded-full bg-brand-soft px-3.5 py-1.5 text-[13px] font-semibold text-brand transition-colors hover:bg-[#e0e3ff]">
          View Details <ArrowRight className="size-3.5" />
        </Link>
      </div>
      {insights.length === 0 ? <p className="text-sm text-ink-3">No insights were reported.</p> : (
        <ul className="space-y-4">
          {insights.map((t) => (
            <li key={t} className="flex gap-3.5 text-[15px] leading-relaxed text-ink">
              <span className="mt-[9px] size-2.5 shrink-0 rounded-full bg-brand" />
              <span>{t}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------------------------------ recommendations
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 } as const;
const PRIORITY_STYLE = { high: "bg-bad-soft text-bad", medium: "bg-warn-soft text-warn", low: "bg-surface-sunken text-ink-3" } as const;

function Recommendations({ data }: { data: ReportResponse }) {
  const recs = [...(data.report.strategy?.recommendations ?? [])]
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]).slice(0, 3);
  return (
    <section className={cn(CARD, "relative overflow-hidden p-6 sm:p-7")}>
      <GrowthArt />
      <div className="relative mb-5 flex items-start gap-3">
        <Star className="mt-0.5 size-7 shrink-0 text-brand" strokeWidth={2} />
        <div>
          <h3 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">Recommendations</h3>
          <p className="text-[13px] text-ink-3">Actionable suggestions for business growth, highest priority first.</p>
        </div>
      </div>
      {recs.length === 0 ? (
        <p className="relative text-sm text-ink-3">The Supervisor did not select the Business Strategist for this analysis, so no recommendations were generated.</p>
      ) : (
        <ol className="relative space-y-4 sm:pr-36">
          {recs.map((rec, i) => (
            <li key={rec.title} className="flex gap-3.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[14px] font-bold text-brand">{i + 1}</span>
              <div className="min-w-0 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-medium text-ink">{rec.title}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", PRIORITY_STYLE[rec.priority])}>{rec.priority}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-3">{rec.action}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Soft rising-bars illustration in the corner of the recommendations card (decorative). */
function GrowthArt() {
  const h = [34, 52, 70, 96];
  return (
    <svg className="pointer-events-none absolute right-5 bottom-5 hidden h-[130px] w-[120px] sm:block" viewBox="0 0 120 130" aria-hidden>
      <defs>
        <linearGradient id="growthBar" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#8b7dff" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#c7c2ff" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      {h.map((v, i) => <rect key={i} x={6 + i * 27} y={128 - v} width="18" height={v} rx="4" fill="url(#growthBar)" />)}
      <path d="M8 86 C 40 74, 70 52, 104 18" stroke="#7c6dff" strokeOpacity="0.55" strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M92 16 L108 12 L104 28" stroke="#7c6dff" strokeOpacity="0.55" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
