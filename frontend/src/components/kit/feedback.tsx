import { AlertTriangle, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }: {
  icon?: React.ElementType; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="mb-3 flex size-10 items-center justify-center rounded-full bg-surface-sunken text-ink-3">
        <Icon className="size-5" />
      </div>
      <div className="text-[15px] font-medium text-ink">{title}</div>
      {description && <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNotice({ title = "Something went wrong", message, action, className }: {
  title?: string; message: React.ReactNode; action?: React.ReactNode; className?: string;
}) {
  return (
    <div role="alert" className={cn("flex items-start gap-3 rounded-xl border border-bad-line bg-bad-soft px-4 py-3", className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-bad">{title}</div>
        <div className="mt-0.5 text-[13px] text-ink-2">{message}</div>
      </div>
      {action}
    </div>
  );
}

export function Shimmer({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-surface-sunken", className)} />;
}

/** Loading placeholder shaped like a page: header, a row of tiles, then a panel. */
export function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Shimmer key={i} className="h-24" />)}
      </div>
      <Shimmer className="h-72" />
    </div>
  );
}
