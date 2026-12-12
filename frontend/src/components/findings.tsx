import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { FindingItem } from "@/lib/api";
import { cn } from "@/lib/utils";

const SEVERITY: Record<FindingItem["severity"], { icon: React.ElementType; label: string; cls: string }> = {
  critical: { icon: AlertOctagon, label: "Critical", cls: "text-bad" },
  warning: { icon: AlertTriangle, label: "Warning", cls: "text-warn" },
  positive: { icon: CheckCircle2, label: "Positive", cls: "text-ok" },
  info: { icon: Info, label: "Insight", cls: "text-ink-3" },
};

/** A list of findings: one row each, divided by hairlines (no nested cards). */
export function FindingList({ items, className, showEvidence = true }: { items: FindingItem[]; className?: string; showEvidence?: boolean }) {
  if (!items.length) return <p className="text-sm text-ink-3">No findings reported.</p>;
  return (
    <ul className={cn("divide-y divide-line", className)}>
      {items.map((f, i) => {
        const s = SEVERITY[f.severity] ?? SEVERITY.info;
        const Icon = s.icon;
        return (
          <li key={i} className="flex gap-3 py-3.5 first:pt-0 last:pb-0">
            <Icon className={cn("mt-0.5 size-4 shrink-0", s.cls)} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <div className="text-sm font-medium text-ink">{f.title}</div>
                <span className={cn("text-xs font-medium", s.cls)}>{s.label}</span>
              </div>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">{f.detail}</p>
              {showEvidence && f.evidence?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.evidence.map((e) => (
                    <code key={e} className="rounded bg-surface-sunken px-1.5 py-0.5 font-mono text-xs text-ink-2">{e}</code>
                  ))}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
