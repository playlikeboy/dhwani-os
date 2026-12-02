import Link from "next/link";
import { cn } from "@/lib/utils";

export function TabLinks({
  tabs,
  active,
}: {
  tabs: Array<{ key: string; label: string; href: string; count?: number; tone?: "coral" | "lime" }>;
  active: string;
}) {
  return (
    <nav className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0" aria-label="Filter">
      {tabs.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            role="tab"
            aria-selected={on}
            scroll={false}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-all active:scale-95",
              on ? "bg-ink text-bg" : "bg-surface-2 text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined ? (
              <span
                className={cn(
                  "min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold tabular-nums",
                  on ? "bg-bg/20" : t.tone === "coral" && t.count > 0 ? "bg-coral text-coral-ink" : "bg-surface-3",
                )}
              >
                {t.count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
