/**
 * Pure contribution-graph maths (no server imports — safe for client components and unit tests).
 *
 * Weeks are Monday-first (rows: Mon … Sun), matching how the club week is shown elsewhere.
 * All dates are Asia/Kolkata local dates (YYYY-MM-DD).
 */
import { addDays, diffDays, startOfWeek, type LocalDate } from "./time";

export type GraphLevel = 0 | 1 | 2 | 3 | 4;

export type GraphCell = {
  date: LocalDate;
  count: number;
  level: GraphLevel;
  /** false for padding cells before `from` / after `to` that only exist to complete a week column. */
  inRange: boolean;
};

/** 0 → 0, 1 → 1, 2 → 2, 3–4 → 3, 5+ → 4. */
export function levelFor(count: number): GraphLevel {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count <= 4) return 3;
  return 4;
}

type DayCounts = Map<LocalDate, number> | Record<LocalDate, number>;
const read = (days: DayCounts, date: LocalDate) => (days instanceof Map ? days.get(date) : days[date]) ?? 0;

/** Week columns (Monday-first) covering [from, to] inclusive. Each week always has 7 cells. */
export function buildGraph(opts: { days: DayCounts; from: LocalDate; to: LocalDate }): GraphCell[][] {
  const { days, from, to } = opts;
  if (diffDays(from, to) < 0) return [];
  const weeks: GraphCell[][] = [];
  let cursor = startOfWeek(from);
  while (diffDays(cursor, to) >= 0) {
    const week: GraphCell[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(cursor, i);
      const inRange = diffDays(from, date) >= 0 && diffDays(date, to) >= 0;
      const count = inRange ? read(days, date) : 0;
      week.push({ date, count, level: levelFor(count), inRange });
    }
    weeks.push(week);
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

/**
 * Streaks over a set of active local dates.
 * The current streak is still alive if the most recent active day is today OR yesterday —
 * a member who practised last night has not "lost" their streak at 00:01.
 */
export function computeStreaks(activeDates: Iterable<LocalDate>, today: LocalDate): { current: number; longest: number } {
  const set = activeDates instanceof Set ? (activeDates as Set<LocalDate>) : new Set(activeDates);
  if (set.size === 0) return { current: 0, longest: 0 };

  const sorted = [...set].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = diffDays(sorted[i - 1]!, sorted[i]!) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  let cursor: LocalDate | null = set.has(today) ? today : set.has(addDays(today, -1)) ? addDays(today, -1) : null;
  let current = 0;
  while (cursor && set.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, longest };
}

export type ActivityRange = "3m" | "6m" | "1y" | "all";
export const ACTIVITY_RANGES: ActivityRange[] = ["3m", "6m", "1y", "all"];

export function parseRange(v: string | string[] | undefined): ActivityRange {
  const s = Array.isArray(v) ? v[0] : v;
  return (ACTIVITY_RANGES as string[]).includes(s ?? "") ? (s as ActivityRange) : "1y";
}
export const RANGE_LABELS: Record<ActivityRange, string> = {
  "3m": "3 months",
  "6m": "6 months",
  "1y": "1 year",
  all: "All time",
};

/** First day shown for a range. `firstActivity` is only used for "all". */
export function rangeStart(range: ActivityRange, today: LocalDate, firstActivity?: LocalDate | null): LocalDate {
  switch (range) {
    case "3m":
      return addDays(today, -90);
    case "6m":
      return addDays(today, -181);
    case "1y":
      return addDays(today, -364);
    case "all":
      return firstActivity && diffDays(firstActivity, today) > 90 ? firstActivity : addDays(today, -90);
  }
}

export const monthKey = (date: LocalDate) => date.slice(0, 7);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1] ?? "?"} ${y}`;
}

/** The `n` month keys (YYYY-MM) ending with the month of `today`, oldest first. */
export function lastMonths(today: LocalDate, n: number): string[] {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.unshift(`${y}-${String(m).padStart(2, "0")}`);
    m--;
    if (m === 0) {
      m = 12;
      y--;
    }
  }
  return out;
}
