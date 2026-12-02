"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "semester", label: "Semester" },
  { value: "year", label: "Academic year" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom" },
] as const;

/** One row of filters above every chart; URL-synced so views are shareable. */
export function PeriodFilter({ current, label }: { current: string; label: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = React.useTransition();
  const [custom, setCustom] = React.useState(current === "custom");
  const [from, setFrom] = React.useState(sp.get("from") ?? "");
  const [to, setTo] = React.useState(sp.get("to") ?? "");

  const push = (params: Record<string, string | null>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(params)) if (v === null) next.delete(k);
    else next.set(k, v);
    start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Time period" className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-surface-2 p-1 scrollbar-none">
          {OPTIONS.map((o) => {
            const on = o.value === "custom" ? custom : !custom && current === o.value;
            return (
              <button
                key={o.value}
                role="tab"
                type="button"
                aria-selected={on}
                onClick={() => {
                  if (o.value === "custom") return setCustom(true);
                  setCustom(false);
                  push({ period: o.value, from: null, to: null });
                }}
                className={cn(
                  "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-all duration-200",
                  on ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink",
                )}
              >
                {o.value === "custom" ? <CalendarRange className="mr-1 inline size-3.5 -translate-y-px" /> : null}
                {o.label}
              </button>
            );
          })}
        </div>
        <span className={cn("label-mono transition-opacity", pending && "animate-pulse")} aria-live="polite">
          {pending ? "tuning…" : `// ${label}`}
        </span>
      </div>
      {custom ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to && from <= to) push({ period: "custom", from, to });
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-ink-3">
            From
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" required />
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-3">
            To
            <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" required />
          </label>
          <Button type="submit" size="sm" disabled={!from || !to || from > to} loading={pending}>
            Apply
          </Button>
        </form>
      ) : null}
    </div>
  );
}
