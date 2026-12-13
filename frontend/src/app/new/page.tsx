"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowRight, BrainCircuit, Check, FileSpreadsheet, Loader2, RefreshCw, Sparkles, UploadCloud } from "lucide-react";
import { ErrorNotice, Label, PageHeader, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, formatNumber, type ColumnMeta, type UploadedDataset } from "@/lib/api";
import { cn } from "@/lib/utils";

const MAX_MB = 10;
const OBJECTIVE_MIN = 5;
const OBJECTIVE_MAX = 2000;

const SAMPLES = [
  { file: "sales_2025.csv", label: "Sales orders", detail: "1,512 rows · revenue, cost, region",
    objective: "Which regions and product categories drive profit, how is data quality, and where should we focus next quarter?" },
  { file: "customers.csv", label: "Customer records", detail: "800 rows · churn, satisfaction",
    objective: "What drives customer churn and satisfaction, and which retention actions should we take?" },
  { file: "expenses_2025.csv", label: "Expense ledger", detail: "600 rows · department, vendor",
    objective: "Where is 2025 spending concentrated by department, category and vendor, and where can we cut costs?" },
];

const EXAMPLES = [
  "Assess data quality and summarize the key patterns",
  "Analyze profitability and financial trends over time",
  "Identify growth opportunities and the biggest risks",
];

const KIND_DOT: Record<ColumnMeta["kind"], string> = {
  numeric: "bg-[#257de0]", date: "bg-[#6a4ce2]", categorical: "bg-[#00b894]", text: "bg-ink-4",
};

function formatBytes(n: number) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

export default function NewAnalysisPage() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dataset, setDataset] = useState<UploadedDataset | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [objective, setObjective] = useState("");
  const [uploading, setUploading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function handleFile(file?: File) {
    if (!file) return;
    setUploadError(null);
    if (!file.name.toLowerCase().endsWith(".csv")) { setUploadError("Only .csv files are supported."); return; }
    if (file.size > MAX_MB * 1024 * 1024) { setUploadError(`This file is ${formatBytes(file.size)}. The limit is ${MAX_MB} MB.`); return; }
    setUploading(true);
    try {
      setDataset(await api.upload(file));
      setFileSize(file.size);
    } catch (e: any) {
      setUploadError(/fetch/i.test(e.message) ? "Can't reach the backend API. Make sure it is running." : e.message);
    } finally { setUploading(false); }
  }

  async function loadSample(sample: (typeof SAMPLES)[number]) {
    setUploadError(null);
    try {
      const blob = await (await fetch(`/samples/${sample.file}`)).blob();
      await handleFile(new File([blob], sample.file, { type: "text/csv" }));
      setObjective((o) => o.trim() ? o : sample.objective);
    } catch (e: any) { setUploadError(e.message); }
  }

  async function start() {
    if (!dataset) return;
    setStartError(null); setStarting(true);
    try {
      const { analysis_id } = await api.startAnalysis(dataset.id, objective.trim());
      router.push(`/activity?id=${analysis_id}`);
    } catch (e: any) { setStartError(e.message); setStarting(false); }
  }

  const trimmed = objective.trim().length;
  const objectiveOk = trimmed >= OBJECTIVE_MIN && objective.length <= OBJECTIVE_MAX;
  const canStart = !!dataset && objectiveOk && !starting;

  return (
    <>
      <PageHeader title="New analysis"
        description="Give the agent team a dataset and a business question. The Supervisor decides which specialists to involve." />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Step 1 ------------------------------------------------------------ */}
        <Panel className="min-w-0">
          <StepHeader n={1} done={!!dataset} title="Dataset" description="Upload a CSV file. It is stored with your analyses so the agents can read it." />
          <div className="space-y-6 px-5 pb-6">
            {!dataset ? (
              <>
                <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]); }}
                  className={cn("flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center transition-colors",
                    dragging ? "border-brand bg-brand-soft" : "border-line-strong bg-surface-muted hover:border-brand-line hover:bg-brand-soft/40")}>
                  <div className="mb-4 flex size-12 items-center justify-center rounded-full border border-line bg-surface shadow-xs">
                    {uploading ? <Loader2 className="size-5 animate-spin text-brand" /> : <UploadCloud className="size-5 text-ink-2" />}
                  </div>
                  <div className="text-[15px] font-medium text-ink">
                    {uploading ? "Validating and profiling your file…" : <>Drop a CSV here, or <span className="text-brand">browse files</span></>}
                  </div>
                  <div className="mt-1.5 text-[13px] text-ink-3">CSV only · up to {MAX_MB} MB · up to 200,000 rows</div>
                </button>
                <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden"
                  onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = ""; }} />
                {uploadError && <ErrorNotice title="Upload failed" message={uploadError} />}
                <div>
                  <Label className="mb-2.5">Or start with a sample dataset</Label>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {SAMPLES.map((s) => (
                      <button key={s.file} type="button" disabled={uploading} onClick={() => loadSample(s)}
                        className="group flex items-start gap-3 rounded-lg border border-line bg-surface p-3.5 text-left transition-colors hover:border-brand-line hover:bg-brand-soft/40 disabled:opacity-50">
                        <FileSpreadsheet className="mt-0.5 size-4 shrink-0 text-ink-4 group-hover:text-brand" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-ink">{s.label}</span>
                          <span className="mt-0.5 block text-[13px] text-ink-3">{s.detail}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <DatasetSummary dataset={dataset} fileSize={fileSize} onReplace={() => { setDataset(null); setFileSize(null); }} />
            )}
          </div>
        </Panel>

        {/* Step 2 ------------------------------------------------------------ */}
        <Panel className="xl:sticky xl:top-8">
          <StepHeader n={2} done={objectiveOk} title="Business objective" description="What should this analysis answer? Plain language works best." />
          <div className="space-y-5 px-5 pb-5">
            <div>
              <Textarea rows={6} value={objective} maxLength={OBJECTIVE_MAX} onChange={(e) => setObjective(e.target.value)}
                aria-describedby="objective-help"
                placeholder="e.g. Which regions and product categories drive profit, and where should we focus next quarter?"
                className="min-h-36 resize-y bg-surface px-3.5 py-3 text-[15px] leading-relaxed" />
              <div id="objective-help" className="mt-1.5 flex justify-between text-[13px] text-ink-3">
                <span>{trimmed > 0 && trimmed < OBJECTIVE_MIN ? "Add a little more detail." : "Mention the decision you need to make."}</span>
                <span className="tabular-nums">{objective.length}/{OBJECTIVE_MAX}</span>
              </div>
            </div>
            <div>
              <Label className="mb-2">Examples</Label>
              <div className="flex flex-col gap-1.5">
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" onClick={() => setObjective(ex)}
                    className="flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-ink-2 transition-colors hover:bg-surface-sunken">
                    <Sparkles className="size-3.5 shrink-0 text-ink-4" /> {ex}
                  </button>
                ))}
              </div>
            </div>
            {startError && <ErrorNotice title="Could not start" message={startError} />}
            <Button size="lg" className="w-full" disabled={!canStart} onClick={start}>
              {starting ? <><Loader2 className="animate-spin" /> Starting…</> : <>Start analysis <ArrowRight /></>}
            </Button>
            <p className="text-center text-[13px] text-ink-3">
              {!dataset ? "Upload a dataset to continue." : !objectiveOk ? "Describe your objective to continue." : "You'll watch the agents work live. Usually 1–3 minutes."}
            </p>
            <div className="flex gap-3 rounded-lg bg-surface-muted p-3.5 text-[13px] leading-relaxed text-ink-3">
              <BrainCircuit className="mt-0.5 size-4 shrink-0 text-brand" />
              The Supervisor reads your columns and objective, then selects only the specialist agents this dataset needs.
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}

function StepHeader({ n, done, title, description }: { n: number; done: boolean; title: string; description: string }) {
  return (
    <div className="flex items-start gap-3 px-5 pt-5 pb-4">
      <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
        done ? "bg-ok text-white" : "bg-ink text-white")}>
        {done ? <Check className="size-4" /> : n}
      </div>
      <div>
        <h2 className="text-[15px] font-semibold leading-7 text-ink">{title}</h2>
        <p className="text-[13px] text-ink-3">{description}</p>
      </div>
    </div>
  );
}

function DatasetSummary({ dataset, fileSize, onReplace }: { dataset: UploadedDataset; fileSize: number | null; onReplace: () => void }) {
  const cols = dataset.columns.columns;
  const missing = cols.reduce((s, c) => s + c.missing, 0);
  const kinds = cols.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c.kind]: (acc[c.kind] ?? 0) + 1 }), {});
  const names = cols.map((c) => c.name);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface-muted px-4 py-3">
        <div className="flex size-9 items-center justify-center rounded-md bg-ok-soft text-ok"><FileSpreadsheet className="size-4" /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-ink">{dataset.filename}</div>
          <div className="text-[13px] text-ink-3">{fileSize !== null && `${formatBytes(fileSize)} · `}Validated and profiled</div>
        </div>
        <Button variant="outline" size="sm" onClick={onReplace}><RefreshCw /> Replace</Button>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        {[
          ["Rows", formatNumber(dataset.row_count)],
          ["Columns", String(cols.length)],
          ["Missing cells", formatNumber(missing)],
          ["Numeric columns", String(kinds.numeric ?? 0)],
        ].map(([k, v]) => (
          <div key={k} className="bg-surface px-4 py-3">
            <div className="text-[13px] text-ink-3">{k}</div>
            <div className="mt-0.5 truncate text-[15px] font-semibold tabular-nums text-ink" title={v}>{v}</div>
          </div>
        ))}
      </div>

      <div>
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <Label>Detected columns</Label>
          <div className="flex gap-3 text-xs text-ink-3">
            {(Object.keys(KIND_DOT) as ColumnMeta["kind"][]).filter((k) => kinds[k]).map((k) => (
              <span key={k} className="flex items-center gap-1.5 capitalize"><span className={cn("size-2 rounded-full", KIND_DOT[k])} />{k}</span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {cols.map((c) => (
            <span key={c.name} title={`${c.kind} · ${c.unique} unique${c.missing ? ` · ${c.missing} missing` : ""}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink-2">
              <span className={cn("size-2 rounded-full", KIND_DOT[c.kind])} />
              {c.name}
              {c.missing > 0 && <span className="text-warn">· {c.missing} missing</span>}
            </span>
          ))}
        </div>
      </div>

      <div>
        <Label className="mb-2.5">Preview · first {dataset.preview.length} rows</Label>
        <div className="max-h-[340px] overflow-auto rounded-lg border border-line">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-surface-muted">
              <tr>
                {names.map((c) => <th key={c} className="border-b border-line px-3 py-2 text-left font-medium whitespace-nowrap text-ink-2">{c}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {dataset.preview.map((row, i) => (
                <tr key={i} className="hover:bg-surface-muted">
                  {names.map((c) => (
                    <td key={c} className="px-3 py-2 whitespace-nowrap text-ink-2 tabular-nums">
                      {row[c] === null || row[c] === undefined ? <span className="text-ink-4">—</span> : String(row[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
