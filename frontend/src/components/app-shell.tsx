"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Bot, CirclePlus, FileText, House, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Overview", icon: House },
  { href: "/new", label: "New Analysis", icon: CirclePlus },
  { href: "/activity", label: "Agent Activity", icon: Bot },
  { href: "/reports", label: "Reports", icon: FileText },
];

function isActiveRoute(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-3">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6d5dfc] to-[#4338ca] text-white shadow-[0_6px_16px_-6px_rgba(99,82,255,0.8)]">
        <BarChart3 className="size-5" strokeWidth={2.4} />
      </div>
      <div className="leading-tight">
        <div className="text-[17px] font-semibold tracking-[-0.01em] text-white">BizIntel AI</div>
        <div className="text-xs text-[#9aa3c7]">Multi-Agent Business Intelligence</div>
      </div>
    </Link>
  );
}

/** Persistent brand tagline, pinned to the bottom of the shared sidebar on every page. */
function Tagline() {
  return (
    <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-gradient-to-br from-[#2a2470] via-[#1d1b52] to-[#151a43] p-4 shadow-[0_10px_30px_-12px_rgba(76,61,230,0.6)]">
      <div className="absolute -right-6 -bottom-10 size-28 rounded-full bg-[#6d5dfc]/40 blur-2xl" aria-hidden />
      <svg className="absolute right-0 bottom-0 left-0 h-10 w-full text-[#6d5dfc]/50" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden>
        <path d="M0 30 C 40 10, 80 40, 120 22 S 180 8, 200 18 L200 40 L0 40 Z" fill="currentColor" />
      </svg>
      <div className="relative flex items-start gap-2.5">
        <Sparkles className="mt-0.5 size-5 shrink-0 text-[#a99dff]" />
        <p className="text-[13px] font-medium leading-snug text-white">Smarter insights.<br />Better decisions.</p>
      </div>
    </div>
  );
}

/** Decorative purple waves along the bottom edge of the sidebar. */
function SidebarWaves() {
  return (
    <svg className="pointer-events-none absolute right-0 bottom-0 left-0 h-40 w-full" viewBox="0 0 256 160" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="sbWave1" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#6d5dfc" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#3b2fb8" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="sbWave2" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#8b7dff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.1" />
        </linearGradient>
      </defs>
      <path d="M0 70 C 60 40, 110 110, 170 80 S 240 50, 256 64 L256 160 L0 160 Z" fill="url(#sbWave1)" />
      <path d="M0 110 C 50 90, 120 140, 180 112 S 236 96, 256 104 L256 160 L0 160 Z" fill="url(#sbWave2)" />
    </svg>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className="sticky top-0 hidden h-screen w-[256px] shrink-0 flex-col overflow-hidden bg-[#0f1433] lg:flex">
        <div className="px-6 pt-6 pb-8"><Logo /></div>
        <nav className="relative flex flex-col gap-1.5 px-4" aria-label="Main">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActiveRoute(pathname, href);
            return (
              <Link key={href} href={href} aria-current={active ? "page" : undefined}
                className={cn("flex h-11 items-center gap-3 rounded-xl px-4 text-[14px] transition-colors",
                  active
                    ? "bg-gradient-to-r from-[#5b4ff0] to-[#6d5dfc] font-medium text-white shadow-[0_8px_20px_-8px_rgba(99,82,255,0.9)]"
                    : "text-[#c9cfe8] hover:bg-white/[0.06] hover:text-white")}>
                <Icon className={cn("size-[18px]", active ? "text-white" : "text-[#8e97c2]")} />
                {label}
              </Link>
            );
          })}
        </nav>
        <SidebarWaves />
        <div className="relative mt-auto p-4 pb-5">
          <Tagline />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 bg-[#0f1433] lg:hidden">
          <div className="flex items-center justify-between px-4 py-3"><Logo /></div>
          <nav className="flex gap-1 overflow-x-auto px-3 pb-3" aria-label="Main">
            {NAV.map(({ href, label }) => (
              <Link key={href} href={href}
                className={cn("h-8 shrink-0 rounded-lg px-3 text-[13px] leading-8",
                  isActiveRoute(pathname, href) ? "bg-[#5b4ff0] font-medium text-white" : "text-[#c9cfe8]")}>
                {label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
