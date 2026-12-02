"use client";
import * as React from "react";
import { Popover } from "radix-ui";
import { motion } from "motion/react";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

export type GraphCell = {
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  count: number;
  minutes?: number;
  details?: Array<{ type: string; description: string; minutes?: number; bandName?: string | null }>;
};

const LEVEL_BG = ["bg-g0", "bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;
const TYPE_LABEL: Record<string, string> = {
  individual_session: "Solo session",
  band_rehearsal: "Band rehearsal",
  event_participation: "Event",
  performance: "Performance",
  contribution: "Contribution",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function levelFor(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

const parse = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: string, n: number) => fmt(new Date(parse(d).getTime() + n * 86_400_000));

/** Monday-start weeks covering [from, to]. */
function buildWeeks(cells: GraphCell[], from: string, to: string) {
  const map = new Map(cells.map((c) => [c.date, c]));
  const fromWd = (parse(from).getUTCDay() + 6) % 7; // 0 = Monday
  let cursor = addDays(from, -fromWd);
  const weeks: Array<Array<GraphCell | null>> = [];
  while (cursor <= to) {
    const week: Array<GraphCell | null> = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(cursor, i);
      week.push(d < from || d > to ? null : (map.get(d) ?? { date: d, count: 0 }));
    }
    weeks.push(week);
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

function CellButton({ cell, index, animate }: { cell: GraphCell; index: number; animate: boolean }) {
  const lvl = levelFor(cell.count);
  const date = parse(cell.date);
  const label = `${cell.count} ${cell.count === 1 ? "activity" : "activities"} on ${date.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })}`;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          data-sound="cell"
          onPointerEnter={() => lvl > 0 && play("cell")}
          className={cn(
            "aspect-square w-full rounded-[3px] outline-none ring-lime-text transition-transform duration-150 hover:scale-125 hover:ring-1 focus-visible:ring-2 data-[state=open]:ring-2",
            LEVEL_BG[lvl],
          )}
          style={animate ? { animation: `cell-in .35s ${Math.min(index * 3, 900)}ms both cubic-bezier(.16,1,.3,1)` } : undefined}
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-64 animate-rise rounded-2xl border border-line bg-surface p-3.5 text-sm shadow-2xl"
        >
          <p className="label-mono">{label.split(" on ")[1]}</p>
          <p className="mt-1 font-display text-xl font-semibold">
            {cell.count === 0 ? "No activity" : `${cell.count} ${cell.count === 1 ? "session" : "sessions"}`}
            {cell.minutes ? <span className="ml-2 text-sm font-normal text-ink-3">{Math.round((cell.minutes / 60) * 10) / 10}h</span> : null}
          </p>
          {cell.details && cell.details.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {cell.details.slice(0, 5).map((d, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-sm", LEVEL_BG[3])} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{d.description}</span>
                    <span className="text-xs text-ink-3">
                      {TYPE_LABEL[d.type] ?? d.type}
                      {d.bandName ? ` · ${d.bandName}` : ""}
                      {d.minutes ? ` · ${Math.round(d.minutes)}m` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : cell.count === 0 ? (
            <p className="mt-1 text-xs text-ink-3">A quiet day. Book the room and fill it in.</p>
          ) : null}
          <Popover.Arrow className="fill-surface" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * GitHub-style contribution graph. Weeks are columns (Monday-first rows); scrolls
 * horizontally on narrow screens, anchored to the most recent week.
 */
export function ContributionGraph({
  cells,
  from,
  to,
  className,
  compact,
  animate = true,
}: {
  cells: GraphCell[];
  from: string;
  to: string;
  className?: string;
  compact?: boolean;
  animate?: boolean;
}) {
  const weeks = React.useMemo(() => buildWeeks(cells, from, to), [cells, from, to]);
  const scroller = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [weeks.length]);
  const cellSize = compact ? 10 : 13;
  const gap = compact ? 2 : 3;
  const monthLabels = weeks.map((w, i) => {
    const first = w.find(Boolean);
    if (!first) return null;
    const m = parse(first.date).getUTCMonth();
    const prev = i > 0 ? weeks[i - 1]!.find(Boolean) : null;
    return !prev || parse(prev.date).getUTCMonth() !== m ? MONTHS[m] : null;
  });
  let idx = 0;
  return (
    <div className={cn("w-full", className)}>
      <div ref={scroller} className="overflow-x-auto scrollbar-none">
        <div className="inline-flex min-w-full flex-col" style={{ gap }}>
          {!compact ? (
            <div className="flex pl-7" style={{ gap }}>
              {monthLabels.map((m, i) => (
                <span key={i} className="text-[10px] text-ink-3" style={{ width: cellSize, overflow: "visible", whiteSpace: "nowrap" }}>
                  {m ?? ""}
                </span>
              ))}
            </div>
          ) : null}
          <div className="flex" style={{ gap }}>
            {!compact ? (
              <div className="flex w-6 flex-col text-[10px] text-ink-3" style={{ gap }}>
                {["Mon", "", "Wed", "", "Fri", "", "Sun"].map((d, i) => (
                  <span key={i} style={{ height: cellSize, lineHeight: `${cellSize}px` }}>
                    {d}
                  </span>
                ))}
              </div>
            ) : null}
            {weeks.map((week, wi) => (
              <div key={wi} className="flex flex-col" style={{ gap, width: cellSize }}>
                {week.map((cell, di) =>
                  cell ? (
                    <CellButton key={cell.date} cell={cell} index={idx++} animate={animate} />
                  ) : (
                    <span key={di} style={{ height: cellSize }} />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
      {!compact ? (
        <div className="mt-3 flex items-center justify-end gap-1.5 text-[11px] text-ink-3">
          Less
          {LEVEL_BG.map((c) => (
            <span key={c} className={cn("size-[11px] rounded-[3px]", c)} />
          ))}
          More
        </div>
      ) : null}
    </div>
  );
}

/** Compact sparkline-ish strip for cards (last N weeks), non-interactive. */
export function MiniGraph({ counts, className }: { counts: number[]; className?: string }) {
  const cols = Math.ceil(counts.length / 7);
  return (
    <div className={cn("grid grid-flow-col grid-rows-7 gap-[2px]", className)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }} aria-hidden>
      {counts.map((c, i) => (
        <motion.span
          key={i}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: i * 0.004 }}
          className={cn("aspect-square rounded-[2px]", LEVEL_BG[levelFor(c)])}
        />
      ))}
    </div>
  );
}
