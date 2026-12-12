"use client";
/**
 * Orchestration Flow card for Agent Activity: live 3D scene (default), 2D fallback,
 * replay of a finished run from its recorded timestamps, and a node detail panel.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowRight, BarChart3, Box, BrainCircuit, DollarSign, FileText, Lightbulb, Loader2, MousePointerClick, Play, RotateCcw,
  ShieldCheck, Square, Workflow, X,
} from "lucide-react";
import { Panel } from "@/components/kit";
import { AGENT_ROLES, Pipeline, durationOf, useElapsed } from "@/components/orchestration";
import { AGENT_LABELS, friendlyError, isActive, type AgentRun, type Analysis } from "@/lib/api";
import { cn } from "@/lib/utils";
import { analysisWindow, buildGraph, type GraphNode, type NodeId, type NodeVisual } from "./orchestration-graph";

const Scene = dynamic(() => import("./Orchestration3D"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-3"><Loader2 className="size-4 animate-spin" /> Loading 3D view…</div>
  ),
});

// ------------------------------------------------------------------------------------------ browser capabilities
let webglCache: boolean | undefined;
function detectWebGL() {
  if (webglCache === undefined) {
    try {
      const c = document.createElement("canvas");
      webglCache = !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch { webglCache = false; }
  }
  return webglCache;
}
const noSubscribe = () => () => {};
const useWebGL = () => useSyncExternalStore(noSubscribe, detectWebGL, () => null);

const RM_QUERY = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(cb: () => void) {
  const m = window.matchMedia(RM_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const useReducedMotion = () => useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(RM_QUERY).matches, () => false);

// Phones: 3D labels would overlap, so the flow opens in 2D there (3D stays one tap away).
const NARROW_QUERY = "(max-width: 639px)";
function subscribeNarrow(cb: () => void) {
  const m = window.matchMedia(NARROW_QUERY);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const useNarrow = () => useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches, () => false);

// ------------------------------------------------------------------------------------------ card
const REPLAY_MS = 15000;
const fmtClock = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export function OrchestrationFlow({ analysis: a }: { analysis: Analysis }) {
  const webgl = useWebGL();
  const reducedMotion = useReducedMotion();
  const narrow = useNarrow();
  const [chosenMode, setMode] = useState<"3d" | "2d" | null>(null);
  const mode = chosenMode ?? (narrow ? "2d" : "3d");
  const [selectedId, setSelectedId] = useState<NodeId | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [replayStart, setReplayStart] = useState<number | null>(null);
  const [replayElapsed, setReplayElapsed] = useState(0);

  const live = isActive(a.status);
  const win = useMemo(() => analysisWindow(a), [a]);
  const canReplay = !live && !!win && win.end > win.start;
  const replaying = replayStart !== null && canReplay;

  useEffect(() => {
    if (replayStart === null) return;
    const id = setInterval(() => {
      const el = Date.now() - replayStart;
      if (el >= REPLAY_MS + 1500) { setReplayStart(null); return; }
      setReplayElapsed(el);
    }, 60);
    return () => clearInterval(id);
  }, [replayStart]);

  const at = replaying && win ? win.start + Math.min(1, replayElapsed / REPLAY_MS) * (win.end - win.start) : null;
  const snapshot = useMemo(() => buildGraph(a, at), [a, at]);
  const onSelect = useCallback((id: NodeId | null) => setSelectedId(id), []);
  const show3d = mode === "3d" && webgl === true;
  const selected = selectedId ? snapshot.nodes[selectedId] : null;

  const startReplay = () => { setReplayElapsed(0); setReplayStart(Date.now()); setMode("3d"); };

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><Box className="size-[18px]" /></div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-ink">Orchestration Flow</h2>
            <p className="text-[13px] text-ink-3">Live multi-agent workflow, driven by recorded agent runs</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RunStatusChip a={a} replaying={replaying} elapsed={replayElapsed} win={win} />
          {canReplay && (
            <button type="button" onClick={replaying ? () => setReplayStart(null) : startReplay} disabled={webgl === false}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink shadow-xs transition-colors hover:bg-surface-muted disabled:opacity-50">
              {replaying ? <Square className="size-3.5" /> : <Play className="size-3.5" />}{replaying ? "Stop replay" : "Replay run"}
            </button>
          )}
          <div className="flex h-8 rounded-lg border border-line-strong bg-surface-sunken p-0.5" role="group" aria-label="View mode">
            {(["3d", "2d"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} disabled={m === "3d" && webgl === false} aria-pressed={mode === m}
                className={cn("rounded-md px-2.5 text-[12px] font-semibold uppercase transition-colors disabled:opacity-40",
                  mode === m ? "bg-surface text-ink shadow-xs" : "text-ink-3 hover:text-ink")}>{m}</button>
            ))}
          </div>
          {show3d && (
            <button type="button" onClick={() => setResetKey((k) => k + 1)}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-ink shadow-xs transition-colors hover:bg-surface-muted">
              <RotateCcw className="size-3.5" /> Reset view
            </button>
          )}
        </div>
      </div>

      {webgl === false && mode === "3d" && (
        <p className="border-b border-line bg-warn-soft px-5 py-2 text-[13px] text-ink-2">3D view needs WebGL, which this browser does not provide. Showing the 2D flow instead.</p>
      )}

      {show3d ? (
        <div className="lg:relative">
          <div className="relative h-[360px] bg-[radial-gradient(ellipse_at_50%_35%,#ffffff_0%,#f3f2ff_45%,#e9e8fc_100%)] sm:h-[440px]">
            <Scene snapshot={snapshot} selectedId={selectedId} onSelect={onSelect} reducedMotion={reducedMotion} resetKey={resetKey} />
            <Legend />
            <p className="pointer-events-none absolute right-4 bottom-3 hidden items-center gap-1.5 text-[11px] text-ink-3 sm:flex">
              <MousePointerClick className="size-3.5" /> Drag to rotate · Scroll to zoom · Click a step for details
            </p>
            {replaying && win && (
              <div className="absolute inset-x-0 bottom-0 h-1 bg-brand-soft">
                <div className="h-full bg-brand transition-[width] duration-75" style={{ width: `${Math.min(100, (replayElapsed / REPLAY_MS) * 100)}%` }} />
              </div>
            )}
          </div>
          {selected && (
            <div className="border-t border-line lg:absolute lg:top-3 lg:right-3 lg:bottom-3 lg:z-40 lg:w-[330px] lg:rounded-xl lg:border lg:shadow-md">
              <NodeDetails a={a} node={selected} onClose={() => setSelectedId(null)} />
            </div>
          )}
        </div>
      ) : webgl === null && mode === "3d" ? (
        <div className="h-[440px] bg-surface-muted" />
      ) : (
        <div className="overflow-x-auto px-5 py-5"><Pipeline analysis={a} /></div>
      )}
    </Panel>
  );
}

function RunStatusChip({ a, replaying, elapsed, win }: { a: Analysis; replaying: boolean; elapsed: number; win: { start: number; end: number } | null }) {
  const base = "flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] font-medium";
  if (replaying && win) {
    const real = Math.min(1, elapsed / REPLAY_MS) * (win.end - win.start);
    const speed = (win.end - win.start) / REPLAY_MS;
    return <span className={cn(base, "bg-brand-soft text-brand")}>Replaying recorded run · {fmtClock(real)} / {fmtClock(win.end - win.start)} · {speed.toFixed(1)}× speed</span>;
  }
  if (isActive(a.status)) {
    return (
      <span className={cn(base, "bg-ok-soft text-ok")}>
        <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-ok" /></span>
        Live · updates every 2s
      </span>
    );
  }
  if (a.status === "failed") return <span className={cn(base, "bg-bad-soft text-bad")}>Run failed</span>;
  return <span className={cn(base, "bg-surface-sunken text-ink-2")}>Completed run</span>;
}

const LEGEND: { label: string; cls: string }[] = [
  { label: "Waiting", cls: "bg-[#c8c4ec]" },
  { label: "Selected", cls: "bg-white ring-2 ring-[#a99dff]" },
  { label: "Running", cls: "bg-[#6d5dfc] shadow-[0_0_0_3px_rgba(109,93,252,0.25)]" },
  { label: "Completed", cls: "bg-[#22c55e]" },
  { label: "Failed", cls: "bg-[#f43f5e]" },
  { label: "Not selected", cls: "bg-[#d9d8e4]" },
];

function Legend() {
  return (
    <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-x-3 gap-y-1 rounded-lg bg-white/80 px-3 py-2 text-[11px] text-ink-2 shadow-xs backdrop-blur sm:max-w-none">
      {LEGEND.map((l) => <span key={l.label} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full", l.cls)} />{l.label}</span>)}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ details
const DETAIL_ICON: Record<NodeId, React.ElementType> = {
  plan: BrainCircuit, select: Workflow, data_analyst: BarChart3, financial_analyst: DollarSign,
  review: ShieldCheck, business_strategist: Lightbulb, report: FileText,
};
const VISUAL_LABEL: Record<NodeVisual, { text: string; cls: string }> = {
  pending: { text: "Waiting", cls: "bg-surface-sunken text-ink-3" },
  selected: { text: "Selected · queued", cls: "bg-brand-soft text-brand" },
  running: { text: "Running", cls: "bg-run-soft text-run" },
  done: { text: "Completed", cls: "bg-ok-soft text-ok" },
  failed: { text: "Failed", cls: "bg-bad-soft text-bad" },
  skipped: { text: "Not selected", cls: "bg-surface-sunken text-ink-3" },
  notReached: { text: "Did not run", cls: "bg-surface-sunken text-ink-3" },
};

function performer(id: NodeId) {
  return id === "data_analyst" || id === "financial_analyst" || id === "business_strategist" ? AGENT_LABELS[id] : id === "report" ? "Supervisor · report generator" : "Supervisor";
}

function NodeDetails({ a, node, onClose }: { a: Analysis; node: GraphNode; onClose: () => void }) {
  const Icon = DETAIL_ICON[node.id];
  const st = VISUAL_LABEL[node.visual];
  const run = node.run;
  return (
    <div className="flex h-full max-h-[520px] flex-col bg-surface lg:max-h-none lg:rounded-xl">
      <div className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: node.color }}><Icon className="size-[18px]" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold leading-tight text-ink">{node.step}. {node.title}</div>
          <div className="mt-0.5 text-[12px] text-ink-3">{performer(node.id)}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="rounded-md p-1 text-ink-3 hover:bg-surface-sunken hover:text-ink"><X className="size-4" /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-[13px]">
        <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-ink-3">Status</dt><dd><span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", st.cls)}>{st.text}</span></dd>
          {run && <><dt className="text-ink-3">Duration</dt><dd className="text-ink"><RunDuration run={run} /></dd></>}
          {run && <><dt className="text-ink-3">Started</dt><dd className="text-ink">{new Date(run.started_at).toLocaleTimeString()}</dd></>}
          {node.attempts > 1 && <><dt className="text-ink-3">Attempts</dt><dd className="text-ink">{node.attempts} (revised after Supervisor review)</dd></>}
        </dl>
        <NodeBody a={a} node={node} />
        {run?.result?.error && <p className="rounded-lg bg-bad-soft px-3 py-2 text-bad">{friendlyError(run.result.error)}</p>}
      </div>
    </div>
  );
}

function RunDuration({ run }: { run: AgentRun }) {
  const running = run.status === "running";
  const elapsed = useElapsed(run.started_at, run.completed_at, running);
  return <>{running ? `${elapsed} so far` : durationOf(run) ?? "—"}</>;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{title}</div>
      {children}
    </div>
  );
}

function NodeBody({ a, node }: { a: Analysis; node: GraphNode }) {
  const plan = a.supervisor_plan ?? {};
  const r = node.run?.result ?? {};
  const sup = (stage: string) => a.agents.filter((x) => x.agent_name === "supervisor" && x.assigned_task?.stage === stage);

  if (node.id === "plan") {
    if (!node.run || node.visual === "running") return <p className="text-ink-3">The Supervisor reads your objective and the dataset profile, then decides which specialists are needed.</p>;
    return (
      <>
        <Section title="Dataset identified as"><p className="text-ink">{r.dataset_type ?? "—"}</p></Section>
        {r.objective_interpretation && <Section title="Objective read as"><p className="leading-relaxed text-ink-2">{r.objective_interpretation}</p></Section>}
        {r.reasoning && <Section title="Reasoning"><p className="leading-relaxed text-ink-2">{r.reasoning}</p></Section>}
      </>
    );
  }

  if (node.id === "select") {
    const selected: string[] | undefined = plan.selected_agents;
    if (node.visual !== "done" || !selected) return <p className="text-ink-3">The selection is made when planning completes.</p>;
    return (
      <Section title="Delegated tasks">
        <ul className="space-y-2.5">
          {["data_analyst", "financial_analyst", "business_strategist"].map((ag) => {
            const on = selected.includes(ag);
            const task = ag === "business_strategist" ? plan.strategist_brief : plan.tasks?.find((t: any) => t.agent === ag)?.instructions;
            return (
              <li key={ag}>
                <div className={cn("font-medium", on ? "text-ink" : "text-ink-4 line-through")}>{AGENT_LABELS[ag]}{!on && <span className="ml-1 font-normal no-underline"> — not selected</span>}</div>
                {on && task && <p className="mt-0.5 line-clamp-3 leading-relaxed text-ink-3">{task}</p>}
              </li>
            );
          })}
        </ul>
      </Section>
    );
  }

  if (node.id === "data_analyst" || node.id === "financial_analyst" || node.id === "business_strategist") {
    if (node.visual === "skipped") return <p className="text-ink-3">The Supervisor did not select this agent for this dataset and objective.</p>;
    const task: string | undefined = node.run?.assigned_task?.instructions
      ?? (node.id === "business_strategist" ? plan.strategist_brief : plan.tasks?.find((t: any) => t.agent === node.id)?.instructions);
    const findings = r.findings?.findings ?? [];
    return (
      <>
        <p className="text-ink-3">{AGENT_ROLES[node.id]}</p>
        {task && <Section title="Assigned task"><p className="leading-relaxed text-ink-2">{task}</p></Section>}
        {node.run?.assigned_task?.feedback && (
          <Section title="Supervisor revision feedback"><p className="rounded-lg bg-warn-soft px-3 py-2 leading-relaxed text-ink-2">{node.run.assigned_task.feedback}</p></Section>
        )}
        {r.tools_run?.length > 0 && <Section title={`Tools executed (${r.tools_run.length})`}><p className="font-mono text-[12px] leading-relaxed text-ink-2">{r.tools_run.join(", ")}</p></Section>}
        {r.findings?.summary && <Section title="Summary"><p className="leading-relaxed text-ink">{r.findings.summary}</p></Section>}
        {findings.length > 0 && (
          <Section title={`Findings (${findings.length})`}>
            <ul className="list-disc space-y-1 pl-4 text-ink-2">{findings.slice(0, 5).map((f: any) => <li key={f.title}>{f.title}</li>)}</ul>
          </Section>
        )}
        {node.id === "business_strategist" && r.recommendations && (
          <Section title="Output">
            <p className="text-ink-2">{r.opportunities?.length ?? 0} opportunities · {r.risks?.length ?? 0} risks · {r.recommendations.length} recommendations</p>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-ink-2">{r.recommendations.slice(0, 3).map((x: any) => <li key={x.title}>{x.title}</li>)}</ul>
          </Section>
        )}
      </>
    );
  }

  if (node.id === "review") {
    const reviews = sup("review");
    if (!reviews.length) return <p className="text-ink-3">The Supervisor checks the specialists&apos; findings against your objective and may send work back once.</p>;
    return (
      <Section title="Review decisions">
        <ul className="space-y-2.5">
          {reviews.map((rv, i) => {
            const res = rv.result ?? {};
            const back = res.decision === "revision_requested";
            return (
              <li key={rv.id}>
                <div className={cn("font-medium", back ? "text-warn" : rv.status === "running" ? "text-run" : "text-ok")}>
                  Review {i + 1}: {rv.status === "running" ? "in progress" : back ? "sent work back" : "approved"}
                </div>
                {res.revisions?.map((x: any) => <p key={x.agent} className="mt-0.5 line-clamp-3 text-ink-3"><span className="font-medium text-ink-2">{AGENT_LABELS[x.agent]}:</span> {x.feedback}</p>)}
                {!back && res.assessment && <p className="mt-0.5 line-clamp-4 leading-relaxed text-ink-3">{res.assessment}</p>}
              </li>
            );
          })}
        </ul>
      </Section>
    );
  }

  // report
  const fin = sup("final_review")[0];
  return (
    <>
      {fin?.result?.notes ? <Section title="Final approval notes"><p className="leading-relaxed text-ink-2">{fin.result.notes}</p></Section>
        : <p className="text-ink-3">The Supervisor consolidates approved findings and generates the final report.</p>}
      {a.has_report && (
        <Link href={`/reports?id=${a.id}`} className="inline-flex items-center gap-1.5 font-semibold text-brand hover:text-brand-hover">Open report <ArrowRight className="size-3.5" /></Link>
      )}
    </>
  );
}
