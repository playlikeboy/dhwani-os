/**
 * Pure availability maths (no DB). All windows are Asia/Kolkata local minutes.
 * A booking is valid only if every local-day piece of it lies inside a (merged)
 * availability window of that date — combining recurring weekly hours with any
 * date-specific holiday / vacation / event overrides.
 */
import { addDays, fromLocal, localDateOf, toLocalParts, weekdayOf, type LocalDate } from "./time";

export type WeeklyWindow = { weekday: number; startMinute: number; endMinute: number };
export type DateOverride = {
  id?: string;
  startDate: LocalDate;
  endDate: LocalDate;
  startMinute: number;
  endMinute: number;
  title?: string;
  kind?: string;
};
export type Interval = { start: Date; end: Date };

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Default Dhwani room schedule: weekdays 00:00–08:00 & 17:30–24:00, weekends all day. */
export const DEFAULT_WEEKLY_WINDOWS: WeeklyWindow[] = [
  { weekday: 0, startMinute: 0, endMinute: 1440 },
  ...[1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, startMinute: 0, endMinute: 480 },
    { weekday, startMinute: 1050, endMinute: 1440 },
  ]),
  { weekday: 6, startMinute: 0, endMinute: 1440 },
];

export function mergeIntervalList(list: Array<[number, number]>): Array<[number, number]> {
  if (list.length === 0) return [];
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}

/** Merge overlapping/adjacent windows per weekday. */
export function mergeWindows(windows: WeeklyWindow[]): Map<number, Array<[number, number]>> {
  const byDay = new Map<number, Array<[number, number]>>();
  for (const w of windows) {
    const list = byDay.get(w.weekday) ?? [];
    list.push([w.startMinute, w.endMinute]);
    byDay.set(w.weekday, list);
  }
  for (const [day, list] of byDay) {
    byDay.set(day, mergeIntervalList(list));
  }
  return byDay;
}

/** Date-specific overrides covering `date` (YYYY-MM-DD). */
export function overridesForDate(date: LocalDate, overrides: DateOverride[] = []): DateOverride[] {
  return overrides.filter((o) => o.startDate <= date && date <= o.endDate);
}

/** Merged open minute-intervals for a specific local date (weekly schedule + overrides). */
export function windowsForDate(
  date: LocalDate,
  windows: WeeklyWindow[],
  overrides: DateOverride[] = [],
  mergedByWeekday?: Map<number, Array<[number, number]>>,
): Array<[number, number]> {
  const base = (mergedByWeekday ?? mergeWindows(windows)).get(weekdayOf(date)) ?? [];
  const extra = overridesForDate(date, overrides).map((o): [number, number] => [o.startMinute, o.endMinute]);
  return extra.length === 0 ? base : mergeIntervalList([...base, ...extra]);
}

/** Split an interval into per-local-day segments: { date, startMinute, endMinute (≤1440) }. */
export function splitByLocalDay(start: Date, end: Date) {
  const out: Array<{ date: LocalDate; weekday: number; startMinute: number; endMinute: number }> = [];
  let cursor = start;
  while (cursor < end) {
    const date = localDateOf(cursor);
    const nextMidnight = fromLocal(addDays(date, 1), 0);
    const segEnd = end < nextMidnight ? end : nextMidnight;
    const startMinute = toLocalParts(cursor).minuteOfDay;
    const endMinute = segEnd.getTime() === nextMidnight.getTime() ? 1440 : toLocalParts(segEnd).minuteOfDay;
    out.push({ date, weekday: weekdayOf(date), startMinute, endMinute });
    cursor = segEnd;
  }
  return out;
}

export function fitsAvailability(
  start: Date,
  end: Date,
  windows: WeeklyWindow[],
  overrides: DateOverride[] = [],
): boolean {
  if (!(end > start)) return false;
  const merged = mergeWindows(windows);
  return splitByLocalDay(start, end).every((seg) =>
    windowsForDate(seg.date, windows, overrides, merged).some(([s, e]) => s <= seg.startMinute && e >= seg.endMinute),
  );
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Availability windows of one local day as absolute intervals. */
export function dayWindows(date: LocalDate, windows: WeeklyWindow[], overrides: DateOverride[] = []): Interval[] {
  const merged = windowsForDate(date, windows, overrides);
  return merged.map(([s, e]) => ({ start: fromLocal(date, s), end: fromLocal(date, e) }));
}

export type SlotState = "available" | "reserved" | "pending" | "blocked" | "unavailable" | "past";

/**
 * Build a slot grid for a local day at `increment`-minute resolution.
 * `busy` carries the state to paint for occupied time.
 */
export function buildDayGrid(opts: {
  date: LocalDate;
  windows: WeeklyWindow[];
  overrides?: DateOverride[];
  busy: Array<Interval & { state: "reserved" | "pending" | "blocked" }>;
  increment: number;
  now: Date;
  minNoticeMinutes: number;
}) {
  const { date, windows, overrides = [], busy, increment, now, minNoticeMinutes } = opts;
  const merged = windowsForDate(date, windows, overrides);
  const earliest = new Date(now.getTime() + minNoticeMinutes * 60_000);
  const slots: Array<{ start: Date; end: Date; minute: number; state: SlotState }> = [];
  for (let minute = 0; minute < 1440; minute += increment) {
    const start = fromLocal(date, minute);
    const end = fromLocal(date, Math.min(minute + increment, 1440));
    let state: SlotState = merged.some(([s, e]) => s <= minute && e >= minute + increment) ? "available" : "unavailable";
    const hit = busy.find((b) => overlaps(b, { start, end }));
    if (hit) state = hit.state;
    else if (state === "available" && start < earliest) state = "past";
    slots.push({ start, end, minute, state });
  }
  return slots;
}

/**
 * Next bookable starts of a given duration, scanning forward from `from`.
 * Pure: caller supplies busy intervals (already padded with buffer).
 */
export function nextAvailableStarts(opts: {
  from: Date;
  horizonDays: number;
  durationMinutes: number;
  increment: number;
  windows: WeeklyWindow[];
  overrides?: DateOverride[];
  busy: Interval[];
  limit: number;
}): Interval[] {
  const { from, horizonDays, durationMinutes, increment, windows, overrides = [], busy, limit } = opts;
  const out: Interval[] = [];
  const startDate = localDateOf(from);
  for (let d = 0; d <= horizonDays && out.length < limit; d++) {
    const date = addDays(startDate, d);
    for (let minute = 0; minute < 1440 && out.length < limit; minute += increment) {
      const start = fromLocal(date, minute);
      if (start < from) continue;
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      if (!fitsAvailability(start, end, windows, overrides)) continue;
      if (busy.some((b) => overlaps(b, { start, end }))) continue;
      out.push({ start, end });
      minute += durationMinutes - increment; // don't suggest overlapping options
    }
  }
  return out;
}
