/**
 * Time filters for analytics. PURE — no DB, no globals besides the `now` argument.
 * Every period is the half-open interval [from, to) with both ends on Asia/Kolkata
 * local midnights (except "all", which runs from the epoch to `now`).
 */
import { addDays, fromLocal, localDateOf, startOfWeek, type LocalDate } from "./time";

export const PERIOD_KINDS = ["week", "month", "semester", "year", "all", "custom"] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

export type PeriodFilter =
  | { kind: Exclude<PeriodKind, "custom"> }
  | { kind: "custom"; from: LocalDate; to: LocalDate };

export type Period = {
  kind: PeriodKind;
  /** Inclusive start instant. */
  from: Date;
  /** Exclusive end instant. */
  to: Date;
  label: string;
};

/** The subset of club settings a period needs. */
export type PeriodCalendar = {
  semesterName?: string;
  semesterStart: LocalDate;
  semesterEnd: LocalDate;
  academicYear?: string;
  academicYearStart: LocalDate;
};

export class PeriodError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeriodError";
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MAX_CUSTOM_DAYS = 366 * 5;

/** Strict calendar validation: rejects 2026-02-30 and friends. */
export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== "string") return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

function shortDate(date: LocalDate): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function addYears(date: LocalDate, years: number): LocalDate {
  const m = DATE_RE.exec(date)!;
  const y = Number(m[1]) + years;
  const candidate = `${y}-${m[2]}-${m[3]}`;
  // 29 Feb → 1 Mar in non-leap years.
  return isLocalDate(candidate) ? candidate : `${y}-03-01`;
}

export function resolvePeriod(filter: PeriodFilter, calendar: PeriodCalendar, now: Date = new Date()): Period {
  const today = localDateOf(now);
  switch (filter.kind) {
    case "week": {
      const monday = startOfWeek(today);
      return { kind: "week", from: fromLocal(monday), to: fromLocal(addDays(monday, 7)), label: "This week" };
    }
    case "month": {
      const first = `${today.slice(0, 7)}-01`;
      const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      return { kind: "month", from: fromLocal(first), to: fromLocal(next), label: "This month" };
    }
    case "semester": {
      if (!isLocalDate(calendar.semesterStart) || !isLocalDate(calendar.semesterEnd)) {
        throw new PeriodError("Semester dates are not configured correctly.");
      }
      if (calendar.semesterEnd < calendar.semesterStart) throw new PeriodError("Semester ends before it starts.");
      return {
        kind: "semester",
        from: fromLocal(calendar.semesterStart),
        to: fromLocal(addDays(calendar.semesterEnd, 1)),
        label: calendar.semesterName?.trim() || "This semester",
      };
    }
    case "year": {
      if (!isLocalDate(calendar.academicYearStart)) throw new PeriodError("Academic year start is not configured correctly.");
      return {
        kind: "year",
        from: fromLocal(calendar.academicYearStart),
        to: fromLocal(addYears(calendar.academicYearStart, 1)),
        label: calendar.academicYear?.trim() ? `Academic year ${calendar.academicYear.trim()}` : "This academic year",
      };
    }
    case "all":
      return { kind: "all", from: new Date(0), to: now, label: "All time" };
    case "custom": {
      if (!isLocalDate(filter.from) || !isLocalDate(filter.to)) throw new PeriodError("Enter valid dates (YYYY-MM-DD).");
      if (filter.to < filter.from) throw new PeriodError("The end date is before the start date.");
      const from = fromLocal(filter.from);
      const to = fromLocal(addDays(filter.to, 1));
      if ((to.getTime() - from.getTime()) / 86_400_000 > MAX_CUSTOM_DAYS) {
        throw new PeriodError("Custom ranges can span at most five years.");
      }
      return {
        kind: "custom",
        from,
        to,
        label: filter.from === filter.to ? shortDate(filter.from) : `${shortDate(filter.from)} – ${shortDate(filter.to)}`,
      };
    }
  }
}

/** Parse untrusted query params (?period=month | ?period=custom&from=…&to=…). Falls back to `fallback`. */
export function parsePeriodFilter(
  params: { period?: string | null; from?: string | null; to?: string | null },
  fallback: Exclude<PeriodKind, "custom"> = "month",
): PeriodFilter {
  const kind = params.period;
  if (kind === "custom") {
    if (isLocalDate(params.from) && isLocalDate(params.to) && params.from <= params.to) {
      return { kind: "custom", from: params.from, to: params.to };
    }
    return { kind: fallback };
  }
  if (kind && (PERIOD_KINDS as readonly string[]).includes(kind)) return { kind: kind as Exclude<PeriodKind, "custom"> };
  return { kind: fallback };
}

/** Whole weeks covered by [from, to), at least 1. */
export function weeksIn(from: Date, to: Date): number {
  return Math.max(1, Math.ceil((to.getTime() - from.getTime()) / (7 * 86_400_000)));
}
