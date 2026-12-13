/** Backend base URL. Tolerates a missing scheme or trailing slash in NEXT_PUBLIC_API_URL. */
export const API_URL = (() => {
  let url = (process.env.NEXT_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");
  if (!url) return "http://localhost:8010";
  if (!/^https?:\/\//.test(url)) url = (/^(localhost|127\.0\.0\.1)/.test(url) ? "http://" : "https://") + url;
  return url;
})();

export type ColumnMeta = {
  name: string; kind: "numeric" | "categorical" | "date" | "text"; dtype: string;
  missing: number; unique: number; min?: number | string; max?: number | string; mean?: number; top_values?: string[];
};
export type Dataset = {
  id: number; filename: string; row_count: number; created_at: string; in_memory: boolean;
  columns: { columns: ColumnMeta[]; row_count: number; column_count: number };
};
export type UploadedDataset = Dataset & { preview: Record<string, unknown>[] };
export type FindingItem = { title: string; detail: string; evidence: string[]; severity: "info" | "positive" | "warning" | "critical" };
export type AgentRun = {
  id: number; agent_name: string; status: string; started_at: string; completed_at: string | null;
  assigned_task: Record<string, any> | null; result: Record<string, any> | null;
  findings: { id: number; review_status: string; findings: Record<string, any> }[];
};
export type Analysis = {
  id: number; dataset_id: number; dataset_filename: string | null; objective: string; status: string;
  supervisor_plan: Record<string, any> | null; created_at: string; agents: AgentRun[]; has_report: boolean;
};
export type ChartSpec = {
  id: string; title: string; type: "line" | "bar"; xKey: string; agent: string;
  series: { key: string; label: string }[]; data: Record<string, any>[];
};
export type Recommendation = {
  title: string; action: string; rationale: string; supporting_findings: string[];
  linked_findings_verified?: string[]; priority: "high" | "medium" | "low"; expected_impact: string;
};
export type ReportResponse = {
  analysis_id: number; created_at: string; charts: ChartSpec[];
  report: {
    title: string; executive_summary: string; objective: string; dataset_type: string; approved: boolean;
    kpis: { label: string; value: string; context?: string | null }[];
    key_trends: string[]; data_quality_notes: string[]; financial_insights: string[]; final_review_notes: string;
    dataset_overview: { filename: string; rows: number; columns: number; column_types: Record<string, number>;
      missing_cells: number; date_range: [string, string] | null };
    data_quality: { missing_values: any; duplicates: any; outliers: any };
    financial_metrics: Record<string, any> | null;
    agent_findings: Record<string, { summary: string; findings: FindingItem[]; limitations: string[] }>;
    strategy: { opportunities: FindingItem[]; risks: FindingItem[]; recommendations: Recommendation[] } | null;
    agents_used: string[]; revisions: number;
  };
};
export type Stats = { datasets: number; analyses: number; completed: number; failed: number };
export type Health = { status: string; database: boolean; database_error: string | null; llm_configured: boolean; llm_model: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { cache: "no-store", ...init });
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail ?? detail; } catch {}
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return res.json();
}

export const api = {
  health: () => request<Health>("/api/health"),
  stats: () => request<Stats>("/api/stats"),
  datasets: () => request<Dataset[]>("/api/datasets"),
  analyses: () => request<Analysis[]>("/api/analyses"),
  analysis: (id: number) => request<Analysis>(`/api/analyses/${id}`),
  report: (id: number) => request<ReportResponse>(`/api/analyses/${id}/report`),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<UploadedDataset>("/api/datasets/upload", { method: "POST", body: fd });
  },
  /** Create an analysis, then start running it. The run request stays open until the analysis
   *  finishes (the backend does the work inside that request so it also works on serverless hosts);
   *  it is not awaited here. Progress and errors are read by polling `analysis(id)`. */
  startAnalysis: async (dataset_id: number, objective: string) => {
    const created = await request<{ analysis_id: number; status: string }>("/api/analyses", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dataset_id, objective }),
    });
    api.runAnalysis(created.analysis_id).catch(() => { /* failures are recorded on the analysis */ });
    return created;
  },
  runAnalysis: (id: number) =>
    request<{ analysis_id: number; status: string }>(`/api/analyses/${id}/run`, { method: "POST" }),
};

export const ACTIVE_STATUSES = ["pending", "starting", "inspecting", "planning", "analyzing", "reviewing", "strategizing", "finalizing"];
export const isActive = (s: string) => ACTIVE_STATUSES.includes(s);

export const AGENT_LABELS: Record<string, string> = {
  supervisor: "Supervisor", data_analyst: "Data Analyst", financial_analyst: "Financial Analyst",
  business_strategist: "Business Strategist",
};

export function formatDate(s: string) {
  return new Date(s).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function formatNumber(v: unknown): string {
  if (typeof v !== "number") return String(v ?? "—");
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (a >= 1e4) return (v / 1e3).toFixed(1) + "K";
  return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export const AGENT_ROLES: Record<string, string> = {
  supervisor: "Reads your question and the dataset, picks the right specialists, checks their work and writes the final report.",
  data_analyst: "Checks data quality (missing values, duplicates, outliers) and finds patterns and trends.",
  financial_analyst: "Calculates revenue, costs, profit and margins — only when the data has money columns.",
  business_strategist: "Turns the analysts' findings into opportunities, risks and recommendations.",
};

/** Turn raw backend/LLM errors into something a person can act on. */
export function friendlyError(raw?: string | null): string {
  if (!raw) return "Something went wrong.";
  if (/rate.?limit|429/i.test(raw)) return "The AI provider's free-tier rate limit was hit. Wait a minute and run it again.";
  if (/not (?:in|longer in) memory|not stored|re-upload/i.test(raw)) return "The file for this dataset isn't stored on the server. Upload the CSV again.";
  if (/tool_use_failed|json_validate_failed|did not match schema/i.test(raw)) return "The AI returned an answer in the wrong format. Running it again usually works.";
  if (/GROQ_API_KEY/i.test(raw)) return "The AI key is missing on the server (GROQ_API_KEY).";
  return raw.length > 160 ? raw.slice(0, 160) + "…" : raw;
}
