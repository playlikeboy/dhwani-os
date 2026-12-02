"use client";
import * as React from "react";
import { addDays, fromLocal, weekdayOf, type LocalDate } from "@/lib/time";
import { cn } from "@/lib/utils";

const DAY = ["S", "M", "T", "W", "T", "F", "S"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Horizontally scrollable date picker with activity dots. */
export function DayStrip({
  start,
  days,
  value,
  onChange,
  today,
  dots,
  disabledAfter,
  className,
}: {
  start: LocalDate;
  days: number;
  value: LocalDate;
  onChange: (d: LocalDate) => void;
  today: LocalDate;
  dots?: Map<LocalDate, number>;
  disabledAfter?: LocalDate;
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const list = React.useMemo(() => Array.from({ length: days }, (_, i) => addDays(start, i)), [start, days]);
  React.useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-date="${value}"]`);
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [value]);
  return (
    <div ref={ref} className={cn("flex snap-x gap-1.5 overflow-x-auto pb-1 scrollbar-none", className)} role="listbox" aria-label="Pick a day">
      {list.map((d) => {
        const on = d === value;
        const n = dots?.get(d) ?? 0;
        const disabled = disabledAfter ? d > disabledAfter : false;
        const firstOfMonth = d.endsWith("-01");
        return (
          <button
            key={d}
            type="button"
            role="option"
            aria-selected={on}
            data-date={d}
            disabled={disabled}
            onClick={() => onChange(d)}
            className={cn(
              "relative flex w-12 shrink-0 snap-center flex-col items-center gap-0.5 rounded-2xl py-2 transition-all duration-200 active:scale-90 disabled:opacity-35",
              on ? "bg-lime text-lime-ink shadow-[0_8px_24px_-10px_var(--lime)]" : "bg-surface-2 text-ink-2 hover:bg-surface-3",
            )}
          >
            <span className={cn("text-[10px] font-semibold uppercase", on ? "text-lime-ink/70" : "text-ink-3")}>
              {firstOfMonth || d === start ? MON[Number(d.slice(5, 7)) - 1] : DAY[weekdayOf(d)]}
            </span>
            <span className="font-display text-lg font-semibold leading-none tabular-nums">{Number(d.slice(8))}</span>
            <span className="flex h-1.5 gap-0.5">
              {d === today && !on ? <span className="size-1.5 rounded-full bg-coral" /> : null}
              {Array.from({ length: Math.min(n, 3) }, (_, i) => (
                <span key={i} className={cn("size-1 rounded-full", on ? "bg-lime-ink/60" : "bg-lime-text")} />
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function dayStripStart(today: LocalDate): LocalDate {
  return addDays(today, -3);
}

export const instantOf = fromLocal;
