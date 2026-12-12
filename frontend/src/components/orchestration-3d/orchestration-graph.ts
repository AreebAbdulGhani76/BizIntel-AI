/**
 * Orchestration graph model for the 3D flow.
 *
 * Every node and connection state is derived from real data returned by GET /api/analyses/{id}:
 * agent_runs (status, started_at, completed_at, assigned_task.stage / .revision) and
 * supervisor_plan.selected_agents. Nothing is simulated.
 *
 * `at` = null  -> live state, read from run statuses (what the backend reports right now).
 * `at` = epoch -> state at that moment, reconstructed from recorded run timestamps (used for replay).
 */
import type { AgentRun, Analysis } from "@/lib/api";

export type NodeId = "plan" | "select" | "data_analyst" | "financial_analyst" | "review" | "business_strategist" | "report";
export type NodeVisual = "pending" | "selected" | "running" | "done" | "failed" | "skipped" | "notReached";
export type EdgeKind = "forward" | "delegate" | "return" | "revision";
export type EdgeVisual = "idle" | "active" | "done" | "failed";

export type GraphNode = {
  id: NodeId; step: string; title: string; kind: "supervisor" | "agent" | "output";
  position: [number, number, number]; color: string;
  visual: NodeVisual; attempts: number; run: AgentRun | null;
};
export type GraphEdge = { id: string; from: NodeId; to: NodeId; kind: EdgeKind; visual: EdgeVisual };
export type GraphSnapshot = { nodes: Record<NodeId, GraphNode>; edges: GraphEdge[]; selected: string[] | null; signature: string };

type RunState = "running" | "done" | "failed";

export const NODE_META: Record<NodeId, { step: string; title: string; kind: GraphNode["kind"]; position: [number, number, number]; color: string }> = {
  plan: { step: "1", title: "Supervisor planning", kind: "supervisor", position: [-7.2, 0, 0], color: "#5b4ff0" },
  select: { step: "2", title: "Agent selection", kind: "supervisor", position: [-4.5, 0, 0], color: "#7c6dff" },
  data_analyst: { step: "3a", title: "Data Analyst", kind: "agent", position: [-1.5, 0, -2.4], color: "#2f7cf6" },
  financial_analyst: { step: "3b", title: "Financial Analyst", kind: "agent", position: [-1.5, 0, 2.4], color: "#10b981" },
  review: { step: "4", title: "Findings review", kind: "supervisor", position: [1.5, 0, 0], color: "#6366f1" },
  business_strategist: { step: "5", title: "Business Strategist", kind: "agent", position: [4.2, 0, 0], color: "#f59e0b" },
  report: { step: "6", title: "Approve & report", kind: "output", position: [6.9, 0, 0], color: "#8b5cf6" },
};

const ts = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

function runStateAt(run: AgentRun, at: number | null): RunState | null {
  if (at === null) {
    if (run.status === "running") return "running";
    if (run.status === "failed") return "failed";
    if (run.status === "completed") return "done";
    return null;
  }
  const start = ts(run.started_at);
  if (!(start <= at)) return null;
  const end = ts(run.completed_at);
  if (Number.isNaN(end) || at < end) return run.status === "failed" && Number.isNaN(end) ? "failed" : "running";
  return run.status === "failed" ? "failed" : "done";
}

/** The latest run (by start) that has begun at `at`, with how many have begun. */
function latestRun(runs: AgentRun[], at: number | null) {
  const started = runs.filter((r) => runStateAt(r, at) !== null);
  return { run: started[started.length - 1] ?? null, attempts: started.length };
}

export function analysisWindow(a: Analysis): { start: number; end: number } | null {
  const start = ts(a.created_at);
  const ends = a.agents.map((r) => ts(r.completed_at)).filter((n) => !Number.isNaN(n));
  if (Number.isNaN(start) || !ends.length) return null;
  return { start, end: Math.max(...ends) };
}

export function buildGraph(a: Analysis, at: number | null): GraphSnapshot {
  const sup = (stage: string) => a.agents.filter((r) => r.agent_name === "supervisor" && r.assigned_task?.stage === stage);
  const work = (agent: string) => a.agents.filter((r) => r.agent_name === agent);
  const failedLive = at === null && a.status === "failed";

  const plan = latestRun(sup("planning"), at);
  const planState = plan.run ? runStateAt(plan.run, at) : null;
  // The selection is only known once the planning run has completed.
  const selected: string[] | null = planState === "done" ? a.supervisor_plan?.selected_agents ?? null : null;

  const waitingVisual = (): NodeVisual => (failedLive ? "notReached" : "pending");
  const fromRun = (r: ReturnType<typeof latestRun>): NodeVisual | null => {
    const s = r.run ? runStateAt(r.run, at) : null;
    return s === "running" ? "running" : s === "failed" ? "failed" : s === "done" ? "done" : null;
  };

  const nodes = {} as Record<NodeId, GraphNode>;
  const put = (id: NodeId, visual: NodeVisual, r: ReturnType<typeof latestRun> | null) => {
    nodes[id] = { id, ...NODE_META[id], visual, attempts: r?.attempts ?? 0, run: r?.run ?? null };
  };

  put("plan", fromRun(plan) ?? waitingVisual(), plan);
  put("select", selected ? "done" : planState === "failed" ? "notReached" : waitingVisual(), plan);

  for (const agent of ["data_analyst", "financial_analyst", "business_strategist"] as const) {
    const r = latestRun(work(agent), at);
    let v: NodeVisual;
    if (selected && !selected.includes(agent)) v = "skipped";
    else v = fromRun(r) ?? (selected ? (failedLive ? "notReached" : "selected") : waitingVisual());
    put(agent, v, r);
  }

  const review = latestRun(sup("review"), at);
  put("review", fromRun(review) ?? waitingVisual(), review);

  const fin = latestRun(sup("final_review"), at);
  let reportVisual = fromRun(fin) ?? waitingVisual();
  if (reportVisual === "done" && at === null && !a.has_report) reportVisual = "running";
  put("report", reportVisual, fin);

  // ------------------------------------------------------------------ connections
  const edges: GraphEdge[] = [];
  const vis = (id: NodeId) => nodes[id].visual;
  const gone = (id: NodeId) => vis(id) === "skipped";
  const isRevision = (id: NodeId) => !!nodes[id].run?.assigned_task?.revision;
  const toward = (to: NodeId): EdgeVisual =>
    vis(to) === "running" ? "active" : vis(to) === "failed" ? "failed" : vis(to) === "done" ? "done" : "idle";
  const add = (from: NodeId, to: NodeId, kind: EdgeKind, visual: EdgeVisual) => {
    if (gone(from) || gone(to)) return;
    edges.push({ id: `${from}-${to}-${kind}`, from, to, kind, visual });
  };

  add("plan", "select", "forward", vis("plan") === "running" ? "active" : vis("plan") === "done" ? "done" : vis("plan") === "failed" ? "failed" : "idle");

  const workers = (["data_analyst", "financial_analyst"] as const).filter((w) => !gone(w));
  for (const w of workers) {
    // Task handed out by the Supervisor: particles flow while the first attempt runs.
    const firstRunning = vis(w) === "running" && !isRevision(w);
    add("select", w, "delegate", firstRunning ? "active" : nodes[w].attempts > 0 ? (vis(w) === "failed" && !isRevision(w) ? "failed" : "done") : "idle");
    // Findings returned to the Supervisor for review.
    add(w, "review", "return", vis("review") === "running" && vis(w) === "done" ? "active" : nodes.review.attempts > 0 && nodes[w].attempts > 0 ? "done" : "idle");
    // Work sent back by the Supervisor: only drawn once a revision run actually exists.
    if (nodes[w].attempts > 1) add("review", w, "revision", vis(w) === "running" && isRevision(w) ? "active" : "done");
  }
  if (selected && workers.length === 0) add("select", "review", "forward", toward("review"));

  if (!gone("business_strategist")) {
    add("review", "business_strategist", "forward", toward("business_strategist"));
    add("business_strategist", "report", "forward", toward("report"));
  } else {
    add("review", "report", "forward", toward("report"));
  }

  const signature = (Object.keys(nodes) as NodeId[]).map((k) => `${k}:${nodes[k].visual}:${nodes[k].attempts}`).join("|")
    + "#" + edges.map((e) => `${e.id}:${e.visual}`).join("|");
  return { nodes, edges, selected, signature };
}
