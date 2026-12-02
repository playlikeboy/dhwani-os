/**
 * Asia/Kolkata time helpers.
 *
 * India has used a fixed UTC+05:30 offset with no DST since 1945, so local wall-clock
 * <-> instant conversion is exact with a constant offset. We still format with
 * Intl + timeZone so output is correct regardless of the server/browser zone.
 */
export const CLUB_TZ = "Asia/Kolkata";
export const IST_OFFSET_MINUTES = 330;
const MINUTE = 60_000;
export const DAY_MS = 86_400_000;

export type LocalDate = string; // YYYY-MM-DD in Asia/Kolkata

/** Instant -> local parts in Asia/Kolkata. */
export function toLocalParts(instant: Date) {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MINUTES * MINUTE);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    minuteOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
  };
}

export function localDateOf(instant: Date): LocalDate {
  const p = toLocalParts(instant);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Local date (YYYY-MM-DD) + minute-of-day (0..1440) in Asia/Kolkata -> instant. */
export function fromLocal(date: LocalDate, minuteOfDay = 0): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Invalid local date: ${date}`);
  const utcMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(utcMidnight + (minuteOfDay - IST_OFFSET_MINUTES) * MINUTE);
}

/** Parse "HH:MM" -> minutes. "24:00" is allowed. */
export function parseHm(hm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) throw new Error(`Invalid time: ${hm}`);
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (mi > 59 || h > 24 || (h === 24 && mi !== 0)) throw new Error(`Invalid time: ${hm}`);
  return h * 60 + mi;
}

export function formatHm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return localDateOf(new Date(fromLocal(date, 0).getTime() + days * DAY_MS));
}

export function weekdayOf(date: LocalDate): number {
  return toLocalParts(fromLocal(date, 0)).weekday;
}

/** Monday of the week containing `date`. */
export function startOfWeek(date: LocalDate): LocalDate {
  const wd = weekdayOf(date);
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

export function todayLocal(now = new Date()): LocalDate {
  return localDateOf(now);
}

export function diffDays(a: LocalDate, b: LocalDate): number {
  return Math.round((fromLocal(b).getTime() - fromLocal(a).getTime()) / DAY_MS);
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(opts: Intl.DateTimeFormatOptions) {
  const key = JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-IN", { timeZone: CLUB_TZ, ...opts });
    fmtCache.set(key, f);
  }
  return f;
}

const asDate = (d: Date | string): Date => (d instanceof Date ? d : new Date(d));

export const formatTime = (d: Date | string) => fmt({ hour: "numeric", minute: "2-digit", hour12: true }).format(asDate(d));
export const formatDay = (d: Date | string) => fmt({ weekday: "short", day: "numeric", month: "short" }).format(asDate(d));
export const formatDayLong = (d: Date | string) =>
  fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(asDate(d));
export const formatDateTime = (d: Date | string) =>
  fmt({ day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(asDate(d));
export const formatMonth = (d: Date | string) => fmt({ month: "long", year: "numeric" }).format(asDate(d));

export function formatRange(start: Date | string, end: Date | string): string {
  const s = asDate(start);
  const e = asDate(end);
  const sameDay = localDateOf(s) === localDateOf(new Date(e.getTime() - 1));
  return sameDay
    ? `${formatDay(s)} · ${formatTime(s)} – ${formatTime(e)}`
    : `${formatDay(s)} ${formatTime(s)} → ${formatDay(e)} ${formatTime(e)}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function relativeTime(d: Date | string, now = new Date()): string {
  const date = asDate(d);
  const diff = date.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60 * MINUTE) return rtf.format(Math.round(diff / MINUTE), "minute");
  if (abs < DAY_MS) return rtf.format(Math.round(diff / (60 * MINUTE)), "hour");
  if (abs < 30 * DAY_MS) return rtf.format(Math.round(diff / DAY_MS), "day");
  return formatDay(date);
}
