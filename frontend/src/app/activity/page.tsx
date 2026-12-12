"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Activity as ActivityIcon, ArrowRight, Check, Clock, Database, Loader2, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { FindingList } from "@/components/findings";
import { OrchestrationFlow } from "@/components/orchestration-3d/orchestration-flow";
import {
  Disclosure, EmptyState, ErrorNotice, Label, PageHeader, PageSkeleton, Panel, PanelHeader, SectionHeader, StatusBadge, Tag,
} from "@/components/kit";
import {
  AGENT_ICON, AGENT_ROLES, agentState, durationOf, nowMessage, runsOf, useElapsed, type StageState,
} from "@/components/orchestration";
import { Button } from "@/components/ui/button";
import { AGENT_LABELS, api, formatDate, friendlyError, isActive, type AgentRun, type Analysis } from "@/lib/api";
import { cn } from "@/lib/utils";

export default function ActivityPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Activity />
    </Suspense>
  );
}

function Activity() {
  const params = useSearchParams();
  const router = useRouter();
  const [list, setList] = useState<Analysis[] | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectedId = Number(params.get("id")) || list?.[0]?.id;

  useEffect(() => {
    api.analyses().then(setList).catch((e) => setError(/fetch/i.test(e.message) ? "Can't reach the backend API." : e.message));
  }, []);

  // Controlled polling: every 2s while the analysis runs; stops when it completes or fails.
  useEffect(() => {
    if (!selectedId) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const tick = async () => {
      try {
        const a = await api.analysis(selectedId);
        if (cancelled) return;
        setAnalysis(a); setError(null);
        if (isActive(a.status)) timer = setTimeout(tick, 2000);
        else api.analyses().then(setList).catch(() => {});
      } catch (e: any) {
        if (cancelled) return;
        setError(e.message);
        timer = setTimeout(tick, 5000); // transient network error: keep trying
      }
    };
    tick();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [selectedId]);

  const current = analysis && analysis.id === selectedId ? analysis : null;

  return (
    <>
      <PageHeader title="Agent activity"
        description="How the Supervisor planned, delegated, reviewed and approved each analysis."
        actions={
          <>
            {list && list.length > 0 && (
              <select aria-label="Select analysis" value={selectedId ?? ""} onChange={(e) => router.push(`/activity?id=${e.target.value}`)}
                className="h-9 w-full min-w-0 sm:w-auto sm:max-w-[320px] rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring">
                {oldestFirst(list).map((a) => <option key={a.id} value={a.id}>#{a.id} · {a.objective.slice(0, 48)}{a.objective.length > 48 ? "…" : ""}</option>)}
              </select>
            )}
            <Button variant="outline" nativeButton={false} render={<Link href="/new" />}><Plus /> New analysis</Button>
          </>
        } />

      {error && !current && <ErrorNotice className="mb-6" title="Could not load activity" message={error} />}
      {list && list.length === 0 ? (
        <Panel>
          <EmptyState icon={ActivityIcon} title="No analyses yet" description="Start an analysis to watch the Supervisor and its agents work in real time."
            action={<Button nativeButton={false} render={<Link href="/new" />}><Plus /> New analysis</Button>} />
        </Panel>
      ) : !current ? (!error && <PageSkeleton />) : (
        <div className="space-y-6">
          <ContextPanel a={current} />

          <OrchestrationFlow analysis={current} />

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <section className="min-w-0">
              <SectionHeader title="Specialist agents" description="Assigned tasks, tools executed and findings" />
              <div className="space-y-4">
                {["data_analyst", "financial_analyst", "business_strategist"].map((agent) => <AgentCard key={agent} a={current} agent={agent} />)}
              </div>
            </section>
            <section className="min-w-0">
              <SectionHeader title="Supervisor decisions" description="Planning, review and approval" />
              <SupervisorTimeline a={current} />
            </section>
          </div>

          <ExecutionLog a={current} />
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------------- context
function ContextPanel({ a }: { a: Analysis }) {
  const active = isActive(a.status);
  const lastDone = a.agents.map((r) => r.completed_at).filter(Boolean).sort().pop() ?? null;
  const elapsed = useElapsed(a.created_at, lastDone, active);
  const failed = a.status === "failed";
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5">
        <div className="min-w-0 max-w-3xl">
          <Label className="mb-1.5">Objective</Label>
          <h2 className="text-lg font-semibold leading-snug text-ink">{a.objective}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
            <span className="flex items-center gap-1.5"><Database className="size-3.5" />{a.dataset_filename}</span>
            <span>Analysis #{a.id}</span>
            <span>Started {formatDate(a.created_at)}</span>
            <span className="flex items-center gap-1.5"><Clock className="size-3.5" />{active ? "Running for " : "Took "}{elapsed}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={a.status} />
          {a.has_report && <Button nativeButton={false} render={<Link href={`/reports?id=${a.id}`} />}>Open report <ArrowRight /></Button>}
          {failed && <RunAgain a={a} />}
        </div>
      </div>
      <div className={cn("mx-5 mt-4 mb-5 flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-sm",
        failed ? "bg-bad-soft text-bad" : active ? "bg-run-soft text-run" : "bg-ok-soft text-ok")}>
        {active ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" /> : failed ? <X className="mt-0.5 size-4 shrink-0" /> : <Check className="mt-0.5 size-4 shrink-0" />}
        <div>
          <span className="font-medium text-ink">{active ? "In progress · " : failed ? "Failed · " : "Completed · "}</span>
          <span className="text-ink-2">{nowMessage(a)}</span>
          {active && <span className="text-ink-3"> This page updates automatically.</span>}
        </div>
      </div>
    </Panel>
  );
}

function RunAgain({ a }: { a: Analysis }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          const { analysis_id } = await api.startAnalysis(a.dataset_id, a.objective);
          router.push(`/activity?id=${analysis_id}`);
        } catch (e: any) { setErr(e.message); setBusy(false); }
      }}>
        {busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Run again
      </Button>
      {err && <span className="max-w-xs text-right text-[13px] text-bad">{friendlyError(err)} <Link href="/new" className="underline">Upload again</Link></span>}
    </div>
  );
}

// --------------------------------------------------------------------------- agents
const STATE_TO_STATUS: Record<StageState, string> = {
  waiting: "waiting", running: "running", done: "completed", failed: "failed", skipped: "skipped",
};

function AgentCard({ a, agent }: { a: Analysis; agent: string }) {
  const state = agentState(a, agent);
  const runs = runsOf(a, agent);
  const last = runs[runs.length - 1];
  const result = last?.result ?? {};
  const plan = a.supervisor_plan ?? {};
  const Icon = AGENT_ICON[agent];
  const task: string | undefined = agent === "business_strategist"
    ? plan.strategist_brief : plan.tasks?.find((t: any) => t.agent === agent)?.instructions;
  const review = last?.findings?.[0]?.review_status;
  const feedback: string | undefined = last?.assigned_task?.feedback;

  if (state === "skipped") {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-surface-muted px-5 py-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-ink-4"><Icon className="size-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-ink-3">{AGENT_LABELS[agent]}</div>
          <div className="text-[13px] text-ink-4">{a.status === "failed" && !plan.selected_agents ? "Did not run because the analysis failed." : "Not selected by the Supervisor for this dataset."}</div>
        </div>
        <StatusBadge status={plan.selected_agents ? "skipped" : "waiting"} />
      </div>
    );
  }

  const findings = result.findings?.findings ?? [];
  const isStrategist = agent === "business_strategist";
  return (
    <Panel>
      <div className="flex items-start gap-3 px-5 pt-4 pb-4">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg",
          state === "running" ? "bg-run text-white" : "bg-brand-soft text-brand")}>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-ink">{AGENT_LABELS[agent]}</h3>
            {runs.length > 1 && <Tag tone="warn" icon={RotateCcw}>{runs.length} attempts</Tag>}
          </div>
          <p className="mt-0.5 text-[13px] text-ink-3">{AGENT_ROLES[agent]}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <StatusBadge status={STATE_TO_STATUS[state]} />
          {review && review !== "pending" && <span className="text-xs text-ink-3">Review: {review.replace(/_/g, " ")}</span>}
        </div>
      </div>

      <div className="space-y-4 border-t border-line px-5 py-4">
        {state === "waiting" && <p className="text-sm text-ink-3">{plan.selected_agents
          ? `Selected by the Supervisor. Waiting for its turn${isStrategist ? " (runs after the analysts are approved)" : ""}.`
          : "Waiting for the Supervisor to decide whether this agent is needed."}</p>}
        {state === "running" && <p className="flex items-center gap-2 text-sm text-run"><Loader2 className="size-4 animate-spin" /> Working{last?.assigned_task?.revision ? " on the Supervisor's revision request" : ""}…</p>}
        {state === "failed" && <ErrorNotice title="Agent failed" message={friendlyError(result.error)} />}

        {result.findings?.summary && <p className="text-sm leading-relaxed text-ink">{result.findings.summary}</p>}
        {isStrategist && result.recommendations && (
          <div className="flex flex-wrap gap-2 text-[13px] text-ink-2">
            <Tag tone="ok">{result.opportunities?.length ?? 0} opportunities</Tag>
            <Tag tone="bad">{result.risks?.length ?? 0} risks</Tag>
            <Tag tone="brand">{result.recommendations.length} recommendations</Tag>
          </div>
        )}

        <div className="space-y-3">
          {task && (
            <Disclosure summary="Assigned task">
              <p className="text-sm leading-relaxed text-ink-2">{task}</p>
            </Disclosure>
          )}
          {feedback && (
            <Disclosure summary="Supervisor revision feedback" defaultOpen={state === "running"}>
              <p className="rounded-lg bg-warn-soft px-3.5 py-2.5 text-sm leading-relaxed text-ink-2">{feedback}</p>
            </Disclosure>
          )}
          {result.tools_run?.length > 0 && (
            <Disclosure summary={`Tools executed (${result.tools_run.length})`}>
              <div className="flex flex-wrap gap-1.5">
                {result.tools_run.map((t: string) => <code key={t} className="rounded-md bg-surface-sunken px-2 py-1 font-mono text-xs text-ink-2">{t}</code>)}
              </div>
            </Disclosure>
          )}
          {findings.length > 0 && (
            <Disclosure summary={`Findings (${findings.length})`}>
              <FindingList items={findings} />
            </Disclosure>
          )}
          {result.findings?.limitations?.length > 0 && (
            <Disclosure summary={`Limitations (${result.findings.limitations.length})`}>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">{result.findings.limitations.map((l: string) => <li key={l}>{l}</li>)}</ul>
            </Disclosure>
          )}
          {isStrategist && result.recommendations?.length > 0 && (
            <Disclosure summary={`Recommendations (${result.recommendations.length})`}>
              <ul className="divide-y divide-line">
                {result.recommendations.map((r: any) => (
                  <li key={r.title} className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0">
                    <span className="text-ink-2">{r.title}</span>
                    <Tag tone={r.priority === "high" ? "bad" : r.priority === "medium" ? "warn" : "neutral"} className="capitalize">{r.priority}</Tag>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </div>
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- supervisor
const SUP_TITLE: Record<string, string> = {
  planning: "Planned the analysis", review: "Reviewed the findings", final_review: "Approved the final report",
};

function SupervisorTimeline({ a }: { a: Analysis }) {
  const runs = runsOf(a, "supervisor");
  if (!runs.length) {
    return <Panel><EmptyState icon={Loader2} title="Waiting for the Supervisor" description="Decisions appear here as soon as the Supervisor makes them." /></Panel>;
  }
  return (
    <Panel>
      <ol className="relative px-5 py-5">
        {runs.map((r, i) => (
          <li key={r.id} className="relative flex gap-3.5 pb-6 last:pb-0">
            {i < runs.length - 1 && <span className="absolute top-8 bottom-0 left-[13px] w-px bg-line" aria-hidden />}
            <DecisionDot run={r} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-ink">{SUP_TITLE[r.assigned_task?.stage] ?? "Supervisor"}</div>
                <DecisionTag run={r} />
              </div>
              <div className="mt-0.5 text-[13px] text-ink-3">{formatDate(r.started_at)}{durationOf(r) && ` · ${durationOf(r)}`}</div>
              <div className="mt-2.5"><DecisionBody run={r} /></div>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function DecisionDot({ run }: { run: AgentRun }) {
  const cls = run.status === "running" ? "bg-run text-white" : run.status === "failed" ? "bg-bad-soft text-bad"
    : run.result?.decision === "revision_requested" ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok";
  const Icon = run.status === "running" ? Loader2 : run.status === "failed" ? X : run.result?.decision === "revision_requested" ? RotateCcw : Check;
  return (
    <div className={cn("relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-surface", cls)}>
      <Icon className={cn("size-3.5", run.status === "running" && "animate-spin")} />
    </div>
  );
}

function DecisionTag({ run }: { run: AgentRun }) {
  if (run.status !== "completed") return <StatusBadge status={run.status} />;
  const d = run.result?.decision;
  if (d === "revision_requested") return <Tag tone="warn" icon={RotateCcw}>Sent work back</Tag>;
  if (d === "plan_created") return <Tag tone="brand">Team selected</Tag>;
  return <Tag tone="ok" icon={Check}>Approved</Tag>;
}

function DecisionBody({ run }: { run: AgentRun }) {
  const r = run.result ?? {};
  const stage = run.assigned_task?.stage;
  if (r.error) return <p className="text-sm text-bad">{friendlyError(r.error)}</p>;
  if (run.status === "running") return <p className="text-sm text-ink-3">Working…</p>;

  if (stage === "planning") {
    const selected: string[] = r.selected_agents ?? [];
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">Identified the dataset as <span className="font-medium text-ink">{r.dataset_type}</span>.</p>
        <div className="flex flex-wrap gap-1.5">
          {["data_analyst", "financial_analyst", "business_strategist"].map((ag) =>
            selected.includes(ag)
              ? <Tag key={ag} tone="brand" icon={Check}>{AGENT_LABELS[ag]}</Tag>
              : <Tag key={ag} tone="neutral" className="line-through decoration-ink-4">{AGENT_LABELS[ag]}</Tag>)}
        </div>
        <Disclosure summary="Why these agents">
          <p className="text-sm leading-relaxed text-ink-2">{r.reasoning}</p>
          {r.objective_interpretation && <p className="mt-2 text-sm leading-relaxed text-ink-3"><span className="font-medium text-ink-2">Objective read as: </span>{r.objective_interpretation}</p>}
        </Disclosure>
      </div>
    );
  }
  if (stage === "review") {
    return (
      <div className="space-y-3">
        {r.revisions?.length > 0 && (
          <ul className="space-y-2.5">
            {r.revisions.map((rv: any) => (
              <li key={rv.agent}>
                <p className="text-sm text-ink-2">Sent back to <span className="font-medium text-ink">{AGENT_LABELS[rv.agent]}</span> for more detail.</p>
                <Disclosure summary="Requested changes" className="mt-1.5">
                  <p className="rounded-lg bg-warn-soft px-3.5 py-2.5 text-sm leading-relaxed text-ink-2">{rv.feedback}</p>
                </Disclosure>
              </li>
            ))}
          </ul>
        )}
        {r.assessment && (
          <Disclosure summary="Assessment">
            <p className="text-sm leading-relaxed text-ink-2">{r.assessment}</p>
          </Disclosure>
        )}
      </div>
    );
  }
  if (stage === "final_review") {
    return r.notes ? <Disclosure summary="Final review notes"><p className="text-sm leading-relaxed text-ink-2">{r.notes}</p></Disclosure> : null;
  }
  return null;
}

// --------------------------------------------------------------------------- log
function ExecutionLog({ a }: { a: Analysis }) {
  const label = (r: AgentRun) => r.agent_name === "supervisor"
    ? `Supervisor · ${({ planning: "planning", review: "review", final_review: "final approval" } as Record<string, string>)[r.assigned_task?.stage] ?? ""}`
    : `${AGENT_LABELS[r.agent_name]}${r.assigned_task?.revision ? " · revision" : ""}`;
  return (
    <Panel>
      <PanelHeader title="Execution log" description={`${a.agents.length} recorded steps, in order`} />
      {a.agents.length === 0 ? <p className="px-5 py-4 text-sm text-ink-3">No steps recorded yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[13px] text-ink-3">
                <th className="w-12 px-5 py-2.5 font-medium">#</th>
                <th className="px-3 py-2.5 font-medium">Step</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Started</th>
                <th className="px-5 py-2.5 text-right font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {a.agents.map((r, i) => (
                <tr key={r.id}>
                  <td className="px-5 py-3 text-ink-4 tabular-nums">{i + 1}</td>
                  <td className="px-3 py-3 font-medium text-ink">{label(r)}</td>
                  <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                  <td className="hidden px-3 py-3 text-ink-3 sm:table-cell">{formatDate(r.started_at)}</td>
                  <td className="px-5 py-3 text-right text-ink-2 tabular-nums">{durationOf(r) ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** Dropdown order: oldest analysis at the top, newest at the bottom (numbers come from the DB sequence). */
function oldestFirst(list: Analysis[]): Analysis[] {
  return [...list].sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at) || x.id - y.id);
}
