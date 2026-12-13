"use client";
/**
 * Orchestration view model + visuals for Agent Activity.
 * Everything here is derived from real agent_runs / supervisor_plan returned by the API;
 * a stage is only shown as running or done when a matching run exists.
 */
import { useEffect, useState } from "react";
import { BarChart3, BrainCircuit, Check, CircleDashed, DollarSign, FileText, Lightbulb, Loader2, Minus, ShieldCheck, X } from "lucide-react";
import { AGENT_LABELS, AGENT_ROLES, friendlyError, type AgentRun, type Analysis } from "@/lib/api";
import { cn } from "@/lib/utils";

export type StageState = "waiting" | "running" | "done" | "skipped" | "failed";

export const WORKERS = ["data_analyst", "financial_analyst"] as const;
export const AGENT_ICON: Record<string, React.ElementType> = {
  supervisor: BrainCircuit, data_analyst: BarChart3, financial_analyst: DollarSign, business_strategist: Lightbulb,
};

export function runsOf(a: Analysis, agent: string, stage?: string) {
  return a.agents.filter((r) => r.agent_name === agent && (!stage || r.assigned_task?.stage === stage));
}

function stateFromRuns(runs: AgentRun[]): StageState | null {
  if (!runs.length) return null;
  const last = runs[runs.length - 1];
  return last.status === "running" ? "running" : last.status === "failed" ? "failed" : "done";
}

export function agentState(a: Analysis, agent: string): StageState {
  const selected: string[] | undefined = a.supervisor_plan?.selected_agents;
  if (selected && !selected.includes(agent)) return "skipped";
  const s = stateFromRuns(runsOf(a, agent));
  if (s) return s;
  return a.status === "failed" ? "skipped" : "waiting";
}

function supState(a: Analysis, stage: string): StageState {
  return stateFromRuns(runsOf(a, "supervisor", stage)) ?? (a.status === "failed" ? "skipped" : "waiting");
}

export function durationOf(run: AgentRun) {
  if (!run.completed_at) return null;
  const s = (+new Date(run.completed_at) - +new Date(run.started_at)) / 1000;
  return s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${s.toFixed(1)}s`;
}

/** Plain-language description of what is happening right now. */
export function nowMessage(a: Analysis): string {
  const running = a.agents.filter((r) => r.status === "running" && r.agent_name !== "supervisor");
  const names = running.map((r) => AGENT_LABELS[r.agent_name]);
  const revising = running.some((r) => r.assigned_task?.revision);
  switch (a.status) {
    case "pending":
    case "starting":
    case "inspecting": return "Reading the dataset: detecting column types, dates and monetary columns.";
    case "planning": return "The Supervisor is reading your objective and choosing which specialist agents to involve.";
    case "analyzing":
      if (!names.length) return "Specialist agents are starting.";
      if (revising) return `The Supervisor sent work back. ${names.join(" and ")} ${names.length > 1 ? "are" : "is"} revising the analysis.`;
      return `${names.join(" and ")} ${names.length > 1 ? "are running in parallel" : "is running"}, computing metrics from your data.`;
    case "reviewing": return "The Supervisor is reviewing the findings against your objective.";
    case "strategizing": return "The Business Strategist is turning reviewed findings into opportunities, risks and recommendations.";
    case "finalizing": return "The Supervisor is consolidating and approving the final report.";
    case "completed": return "The Supervisor approved the final report.";
    case "failed": return friendlyError(a.supervisor_plan?.error);
    default: return a.status;
  }
}

export function useElapsed(start: string, end: string | null, running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const stop = running ? now : end ? +new Date(end) : now;
  const secs = Math.max(0, Math.round((stop - +new Date(start)) / 1000));
  return `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
}

// --------------------------------------------------------------------------- pipeline
const NODE_STYLE: Record<StageState, { wrap: string; icon: string; label: string; Icon: React.ElementType | null }> = {
  waiting: { wrap: "border-line bg-surface", icon: "bg-surface-sunken text-ink-4", label: "Waiting", Icon: CircleDashed },
  running: { wrap: "border-run-line bg-run-soft/60 ring-4 ring-run-soft", icon: "bg-run text-white", label: "Running", Icon: Loader2 },
  done: { wrap: "border-line bg-surface", icon: "bg-ok-soft text-ok", label: "Done", Icon: Check },
  skipped: { wrap: "border-dashed border-line bg-surface-muted", icon: "bg-surface-sunken text-ink-4", label: "Not selected", Icon: Minus },
  failed: { wrap: "border-bad-line bg-bad-soft/60", icon: "bg-bad-soft text-bad", label: "Failed", Icon: X },
};

function PipelineNode({ title, subtitle, state, icon: Icon, note, skippedLabel }: {
  title: string; subtitle?: string; state: StageState; icon: React.ElementType; note?: string; skippedLabel?: string;
}) {
  const s = NODE_STYLE[state];
  const StateIcon = s.Icon;
  const label = state === "skipped" && skippedLabel ? skippedLabel : subtitle && state !== "waiting" ? subtitle : s.label;
  return (
    <div className={cn("flex min-w-0 items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors", s.wrap)}>
      <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", s.icon)}>
        <Icon className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn("text-[13px] font-medium leading-snug", state === "skipped" ? "text-ink-3" : "text-ink")}>{title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-ink-3">
          {StateIcon && <StateIcon className={cn("size-3", state === "running" && "animate-spin text-run", state === "done" && "text-ok")} />}
          <span>{label}</span>
          {note && <span className="font-medium text-warn">· {note}</span>}
        </div>
      </div>
    </div>
  );
}

function Connector() {
  return <div className="hidden w-4 shrink-0 items-center lg:flex" aria-hidden><div className="h-px w-full bg-line-strong" /></div>;
}

function StageColumn({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-2", className)}>
      <div className="text-xs font-medium uppercase tracking-[0.06em] text-ink-4">{label}</div>
      <div className="flex flex-1 flex-col justify-center gap-2">{children}</div>
    </div>
  );
}

export function Pipeline({ analysis: a }: { analysis: Analysis }) {
  const reviews = runsOf(a, "supervisor", "review");
  const sentBack = reviews.filter((r) => r.result?.decision === "revision_requested").length;
  const lastDur = (runs: AgentRun[]) => (runs.length ? durationOf(runs[runs.length - 1]) ?? undefined : undefined);
  const attempts = (agent: string) => runsOf(a, agent).length;
  const reportState: StageState = a.has_report ? "done" : a.status === "failed" ? "skipped" : a.status === "finalizing" ? "running" : "waiting";

  return (
    <div className="flex flex-col gap-4 lg:min-w-[920px] lg:flex-row lg:items-stretch lg:gap-2">
      <StageColumn label="1 · Plan">
        <PipelineNode title="Supervisor planning" icon={BrainCircuit} state={supState(a, "planning")} subtitle={lastDur(runsOf(a, "supervisor", "planning"))} />
      </StageColumn>
      <Connector />
      <StageColumn label="2 · Agents in parallel" className="lg:flex-[1.2]">
        {WORKERS.map((w) => (
          <PipelineNode key={w} title={AGENT_LABELS[w]} icon={AGENT_ICON[w]} state={agentState(a, w)}
            subtitle={lastDur(runsOf(a, w))}
            note={attempts(w) > 1 ? `${attempts(w)} attempts` : undefined} />
        ))}
      </StageColumn>
      <Connector />
      <StageColumn label="3 · Review">
        <PipelineNode title="Findings review" icon={ShieldCheck} state={supState(a, "review")}
          subtitle={reviews.length ? "Approved" : undefined} note={sentBack ? `${sentBack} revision` : undefined} />
      </StageColumn>
      <Connector />
      <StageColumn label="4 · Strategy">
        <PipelineNode title="Business Strategist" icon={Lightbulb} state={agentState(a, "business_strategist")} subtitle={lastDur(runsOf(a, "business_strategist"))} />
      </StageColumn>
      <Connector />
      <StageColumn label="5 · Approve">
        <PipelineNode title="Supervisor approval" icon={BrainCircuit} state={supState(a, "final_review")} subtitle={lastDur(runsOf(a, "supervisor", "final_review"))} />
      </StageColumn>
      <Connector />
      <StageColumn label="6 · Report">
        <PipelineNode title="Final report" icon={FileText} state={reportState} subtitle="Ready" />
      </StageColumn>
    </div>
  );
}

export { AGENT_ROLES };
