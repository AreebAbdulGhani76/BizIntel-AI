import { Check, CircleDashed, Loader2, Minus, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type Tone = "ok" | "warn" | "bad" | "run" | "neutral" | "brand";

const TONE: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok ring-ok-line",
  warn: "bg-warn-soft text-warn ring-warn-line",
  bad: "bg-bad-soft text-bad ring-bad-line",
  run: "bg-run-soft text-run ring-run-line",
  brand: "bg-brand-soft text-brand ring-brand-line",
  neutral: "bg-surface-sunken text-ink-3 ring-line",
};

/** Pill tag. Text always carries the meaning; color only reinforces it. */
export function Tag({ tone = "neutral", icon: Icon, children, className }: {
  tone?: Tone; icon?: React.ElementType; children: React.ReactNode; className?: string;
}) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", TONE[tone], className)}>
      {Icon && <Icon className="size-3.5" />}
      {children}
    </span>
  );
}

const STATUS: Record<string, { tone: Tone; label: string; icon: React.ElementType; spin?: boolean }> = {
  completed: { tone: "ok", label: "Completed", icon: Check },
  approved: { tone: "ok", label: "Approved", icon: Check },
  approved_with_notes: { tone: "ok", label: "Approved with notes", icon: Check },
  failed: { tone: "bad", label: "Failed", icon: X },
  revision_requested: { tone: "warn", label: "Revision requested", icon: RotateCcw },
  pending: { tone: "neutral", label: "Queued", icon: CircleDashed },
  starting: { tone: "run", label: "Starting", icon: Loader2, spin: true },
  skipped: { tone: "neutral", label: "Not selected", icon: Minus },
  waiting: { tone: "neutral", label: "Waiting", icon: CircleDashed },
  running: { tone: "run", label: "Running", icon: Loader2, spin: true },
  inspecting: { tone: "run", label: "Inspecting data", icon: Loader2, spin: true },
  planning: { tone: "run", label: "Planning", icon: Loader2, spin: true },
  analyzing: { tone: "run", label: "Analyzing", icon: Loader2, spin: true },
  reviewing: { tone: "run", label: "Reviewing", icon: Loader2, spin: true },
  strategizing: { tone: "run", label: "Strategizing", icon: Loader2, spin: true },
  finalizing: { tone: "run", label: "Finalizing", icon: Loader2, spin: true },
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? { tone: "neutral" as Tone, label: status.replace(/_/g, " "), icon: CircleDashed };
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap", TONE[s.tone], className)}>
      <Icon className={cn("size-3.5", s.spin && "animate-spin")} />
      {s.label}
    </span>
  );
}

/** Small status dot with a label, used in the sidebar system panel. */
export function StatusDot({ ok, label, detail }: { ok: boolean | null; label: string; detail?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[13px]">
      <span className="flex min-w-0 items-center gap-2 text-ink-2">
        <span className={cn("size-2 shrink-0 rounded-full", ok === null ? "bg-ink-4" : ok ? "bg-ok" : "bg-bad")} />
        {label}
      </span>
      {detail && <span className="truncate text-xs text-ink-4" title={detail}>{detail}</span>}
    </div>
  );
}
