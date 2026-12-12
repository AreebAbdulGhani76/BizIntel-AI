import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Headline metric. Value is large; label and hint stay readable (>=13px). */
export function StatTile({ label, value, icon: Icon, hint, tone }: {
  label: string; value: React.ReactNode; icon?: React.ElementType; hint?: React.ReactNode; tone?: "bad" | "ok";
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-5 shadow-xs">
      <div className="flex items-center justify-between text-[13px] font-medium text-ink-3">
        {label}
        {Icon && <Icon className={cn("size-4 text-ink-4", tone === "bad" && "text-bad", tone === "ok" && "text-ok")} />}
      </div>
      <div className="text-[28px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">{value}</div>
      {hint && <div className="text-[13px] text-ink-3">{hint}</div>}
    </div>
  );
}

/** Two-column key/value rows for metric tables. */
export function KeyValueList({ rows, className }: { rows: { k: React.ReactNode; v: React.ReactNode; muted?: boolean }[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line", className)}>
      {rows.map((r, i) => (
        <div key={i} className="flex items-baseline justify-between gap-6 py-2.5 text-sm">
          <dt className="text-ink-3">{r.k}</dt>
          <dd className={cn("text-right font-medium tabular-nums", r.muted ? "text-ink-3" : "text-ink")}>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Native, accessible expand/collapse for long details. */
export function Disclosure({ summary, children, defaultOpen, className }: {
  summary: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean; className?: string;
}) {
  return (
    <details open={defaultOpen} className={cn("group/disc", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-ink-2 select-none hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-ink-4 transition-transform group-open/disc:rotate-90" />
        {summary}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Bulleted list with consistent rhythm. */
export function BulletList({ items, className }: { items: React.ReactNode[]; className?: string }) {
  return (
    <ul className={cn("space-y-2.5", className)}>
      {items.map((t, i) => (
        <li key={i} className="flex gap-3 text-sm leading-relaxed text-ink-2">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ink-4" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}
