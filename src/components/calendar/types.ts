import type { DateOverride, WeeklyWindow } from "@/lib/availability";
import { addDays, fromLocal, startOfWeek, toLocalParts, type LocalDate } from "@/lib/time";

export type CalBooking = {
  id: string;
  title: string;
  type: "individual" | "band";
  status: "pending" | "confirmed" | "cancelled" | "declined" | "completed" | "no_show";
  startsAt: Date;
  endsAt: Date;
  bookedBy: string;
  bandName: string | null;
  bandSlug: string | null;
  isMine: boolean;
  isParticipant: boolean;
};
export type CalBlock = { id: string; startsAt: Date; endsAt: Date; reason: string };
export type CalEvent = {
  id: string;
  slug: string;
  title: string;
  type: string;
  venue: string;
  startsAt: Date;
  endsAt: Date;
  accentColor: string;
  /** Club meetings share this layer; they link to /meetings/[id] instead of /events/[slug]. */
  kind?: "event" | "meeting";
  href?: string;
};
export type ScheduleData = { bookings: CalBooking[]; blocks: CalBlock[]; events: CalEvent[] };

export type BookingRules = {
  slotIncrementMinutes: number;
  defaultDurationMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  bufferMinutes: number;
  requireApproval: boolean;
};

export type CalView = "day" | "week" | "month" | "agenda";
export const CAL_VIEWS: CalView[] = ["day", "week", "month", "agenda"];

export type Selection = { start: Date; end: Date };

/** Visible range for a view anchored at `date`. */
export function rangeFor(view: CalView, date: LocalDate): { from: LocalDate; days: number } {
  if (view === "day") return { from: date, days: 1 };
  if (view === "week") return { from: startOfWeek(date), days: 7 };
  if (view === "agenda") return { from: date, days: 14 };
  const first = `${date.slice(0, 7)}-01` as LocalDate;
  return { from: startOfWeek(first), days: 42 };
}

export function rangeInstants(view: CalView, date: LocalDate) {
  const r = rangeFor(view, date);
  // pad a day either side so midnight-crossing items are present
  return { from: fromLocal(addDays(r.from, -1), 0), to: fromLocal(addDays(r.from, r.days + 1), 0) };
}

export function stepDate(view: CalView, date: LocalDate, dir: 1 | -1): LocalDate {
  if (view === "day") return addDays(date, dir);
  if (view === "week") return addDays(date, 7 * dir);
  if (view === "agenda") return addDays(date, 14 * dir);
  const p = toLocalParts(fromLocal(date, 0));
  let y = p.year;
  let m = p.month + dir;
  if (m < 1) {
    m = 12;
    y--;
  } else if (m > 12) {
    m = 1;
    y++;
  }
  return `${y}-${String(m).padStart(2, "0")}-01` as LocalDate;
}

export const isLive = (b: CalBooking) => b.status === "pending" || b.status === "confirmed";
export const occupies = (b: CalBooking) => b.status !== "cancelled" && b.status !== "declined";

/** Clip an interval to a local day; returns minute offsets or null. */
export function clipToDay(start: Date, end: Date, date: LocalDate) {
  const dayStart = fromLocal(date, 0).getTime();
  const dayEnd = dayStart + 86_400_000;
  const s = Math.max(start.getTime(), dayStart);
  const e = Math.min(end.getTime(), dayEnd);
  if (e <= s) return null;
  return { startMin: (s - dayStart) / 60_000, endMin: (e - dayStart) / 60_000 };
}

export function bandHue(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

export type Windows = WeeklyWindow[];
export type OpenOverrides = DateOverride[];

export function hydrate(data: ScheduleData): ScheduleData {
  const d = (v: Date | string) => (v instanceof Date ? v : new Date(v));
  return {
    bookings: data.bookings.map((b) => ({ ...b, startsAt: d(b.startsAt), endsAt: d(b.endsAt) })),
    blocks: data.blocks.map((b) => ({ ...b, startsAt: d(b.startsAt), endsAt: d(b.endsAt) })),
    events: data.events.map((e) => ({ ...e, startsAt: d(e.startsAt), endsAt: d(e.endsAt) })),
  };
}

export const HATCH =
  "repeating-linear-gradient(135deg, color-mix(in oklab, var(--ink) 7%, transparent) 0 2px, transparent 2px 9px)";
export const HATCH_CORAL =
  "repeating-linear-gradient(135deg, color-mix(in oklab, var(--coral) 30%, transparent) 0 3px, color-mix(in oklab, var(--coral) 8%, transparent) 3px 10px)";

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MO = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Tuesday, 1 December 2026" in IST, built without Intl so server and browser render identical text. */
export function dayLong(d: Date): string {
  const p = toLocalParts(d);
  return `${WD[p.weekday]}, ${p.day} ${MO[p.month - 1]} ${p.year}`;
}
