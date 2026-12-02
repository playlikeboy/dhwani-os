"use client";
import * as React from "react";
import { motion } from "motion/react";
import { mergeWindows, overridesForDate, windowsForDate, type DateOverride } from "@/lib/availability";
import { addDays, type LocalDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import { clipToDay, occupies, type ScheduleData, type Windows } from "./types";

const HEAD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function MonthView({
  from,
  anchor,
  data,
  windows,
  overrides = [],
  today,
  onPick,
}: {
  from: LocalDate;
  anchor: LocalDate;
  data: ScheduleData;
  windows: Windows;
  overrides?: DateOverride[];
  today: LocalDate;
  onPick: (d: LocalDate) => void;
}) {
  const merged = React.useMemo(() => mergeWindows(windows), [windows]);
  const month = anchor.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div className="overflow-hidden rounded-[1.25rem] border border-line bg-surface">
      <div className="grid grid-cols-7 border-b border-line">
        {HEAD.map((h) => (
          <div key={h} className="py-2 text-center text-[11px] font-medium uppercase tracking-wider text-ink-3">
            <span className="sm:hidden">{h[0]}</span>
            <span className="hidden sm:inline">{h}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const dayOverrides = overridesForDate(d, overrides);
          const available = windowsForDate(d, windows, overrides, merged).reduce((s, [a, b]) => s + (b - a), 0);
          let booked = 0;
          let mine = 0;
          let count = 0;
          for (const b of data.bookings) {
            if (!occupies(b)) continue;
            const c = clipToDay(b.startsAt, b.endsAt, d);
            if (!c) continue;
            booked += c.endMin - c.startMin;
            count++;
            if (b.isMine || b.isParticipant) mine++;
          }
          const blocked = data.blocks.some((b) => clipToDay(b.startsAt, b.endsAt, d));
          const evs = data.events.filter((e) => clipToDay(e.startsAt, e.endsAt, d));
          const ratio = available > 0 ? Math.min(1, booked / available) : 0;
          const inMonth = d.startsWith(month);
          const isToday = d === today;
          return (
            <button
              key={d}
              type="button"
              onClick={() => onPick(d)}
              className={cn(
                "group relative flex min-h-[4.25rem] flex-col items-stretch gap-1 border-b border-r border-line p-1.5 text-left transition-colors hover:bg-surface-2 sm:min-h-24 sm:p-2",
                (i + 1) % 7 === 0 && "border-r-0",
                !inMonth && "bg-bg/40 text-ink-3",
              )}
              aria-label={`${d}: ${count} bookings`}
            >
              <span className="flex items-center justify-between">
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full font-display text-sm font-semibold tabular-nums",
                    isToday && "bg-lime text-lime-ink",
                  )}
                >
                  {Number(d.slice(8))}
                </span>
                {mine > 0 ? <span className="size-2 rounded-full bg-lime-text" title="You have a session" /> : null}
              </span>
              <span className="hidden flex-col gap-0.5 sm:flex">
                {dayOverrides.slice(0, 1).map((o, idx) => (
                  <span
                    key={o.id ?? `${d}-${idx}`}
                    className="truncate rounded bg-lime/15 px-1 text-[10px] font-semibold text-lime-text"
                    title={o.title || "Open day"}
                  >
                    {o.title || "Open day"}
                  </span>
                ))}
                {evs.slice(0, 1).map((e) => (
                  <span key={e.id} className="truncate rounded px-1 text-[10px] font-semibold text-white" style={{ background: e.accentColor }}>
                    ★ {e.title}
                  </span>
                ))}
                {count > 0 ? <span className="text-[10px] text-ink-3">{count} session{count === 1 ? "" : "s"}</span> : null}
                {blocked ? <span className="text-[10px] font-semibold text-coral">Blocked</span> : null}
              </span>
              <span className="mt-auto flex items-center gap-1 sm:hidden">
                {evs.length ? <span className="size-1.5 rounded-full bg-coral" /> : null}
                {Array.from({ length: Math.min(count, 3) }, (_, k) => (
                  <span key={k} className="size-1 rounded-full bg-ink-3" />
                ))}
              </span>
              {available > 0 ? (
                <span className="mt-auto h-1 overflow-hidden rounded-full bg-surface-3" title={`${Math.round(ratio * 100)}% booked`}>
                  <motion.span
                    className={cn("block h-full rounded-full", ratio > 0.75 ? "bg-coral" : "bg-lime-text")}
                    initial={{ width: 0 }}
                    animate={{ width: `${ratio * 100}%` }}
                    transition={{ duration: 0.6, delay: i * 0.008, ease: [0.16, 1, 0.3, 1] }}
                  />
                </span>
              ) : (
                <span className="mt-auto h-1 rounded-full bg-surface-3/50" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
