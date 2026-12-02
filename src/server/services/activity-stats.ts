/**
 * Read models for the contribution graph and activity statistics.
 *
 * Everything here is derived from member_activities / band_activities — rows that only exist
 * for VERIFIED activity (attendance, event participation, approved contributions). Reservations,
 * cancelled bookings and no-shows never appear, so booking spam cannot inflate any number.
 * Rows with revoked_at set are ignored.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { bandActivities, bandMembers, bands, bookingParticipants, bookings, memberActivities } from "@/db/schema";
import {
  buildGraph,
  computeStreaks,
  lastMonths,
  monthKey,
  monthLabel,
  rangeStart,
  type ActivityRange,
  type GraphCell,
} from "@/lib/contribution";
import { addDays, todayLocal, type LocalDate } from "@/lib/time";

export type ActivityKind = "individual_session" | "band_rehearsal" | "event_participation" | "performance" | "contribution";
const PRACTICE: ActivityKind[] = ["individual_session", "band_rehearsal"];

export type ActivityDetail = {
  id: string;
  type: ActivityKind;
  description: string;
  minutes: number;
  occurredAt: Date;
  bandName?: string | null;
  attendees?: number;
};

export type ActivityDay = { count: number; minutes: number; details: ActivityDetail[] };

export type ActivitySummary = {
  range: ActivityRange;
  from: LocalDate;
  to: LocalDate;
  /** Monday-first week columns for the graph. */
  weeks: GraphCell[][];
  /** Sparse: only days with activity inside the range (tooltip data). */
  days: Record<LocalDate, ActivityDay>;
  /** Totals inside the selected range. */
  rangeTotals: { activities: number; sessions: number; practiceMinutes: number; activeDays: number };
  /** All-time totals. */
  totals: {
    activities: number;
    /** Attended practice sessions (individual + band). */
    sessions: number;
    practiceMinutes: number;
    practiceHours: number;
    activeDays: number;
    currentStreak: number;
    longestStreak: number;
    mostActiveMonth: { month: string; label: string; count: number } | null;
  };
  monthly: Array<{ month: string; label: string; count: number; minutes: number; hours: number }>;
  byType: Record<ActivityKind, number>;
  recent: Array<ActivityDetail & { date: LocalDate }>;
};

type Row = ActivityDetail & { date: LocalDate };

const hours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;

function summarize(rows: Row[], range: ActivityRange, now: Date): ActivitySummary {
  const today = todayLocal(now);
  const sorted = [...rows].sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
  const first = sorted.length ? sorted[sorted.length - 1]!.date : null;
  const from = rangeStart(range, today, first);

  const counts = new Map<LocalDate, number>();
  const days: Record<LocalDate, ActivityDay> = {};
  const byMonth = new Map<string, { count: number; minutes: number }>();
  const byType: Record<ActivityKind, number> = {
    individual_session: 0,
    band_rehearsal: 0,
    event_participation: 0,
    performance: 0,
    contribution: 0,
  };
  let sessions = 0;
  let practiceMinutes = 0;
  const rangeTotals = { activities: 0, sessions: 0, practiceMinutes: 0, activeDays: 0 };

  for (const r of sorted) {
    counts.set(r.date, (counts.get(r.date) ?? 0) + 1);
    byType[r.type]++;
    const practice = PRACTICE.includes(r.type);
    if (practice) {
      sessions++;
      practiceMinutes += r.minutes;
    }
    const mk = monthKey(r.date);
    const m = byMonth.get(mk) ?? { count: 0, minutes: 0 };
    m.count++;
    m.minutes += r.minutes;
    byMonth.set(mk, m);

    if (r.date >= from && r.date <= today) {
      const day = (days[r.date] ??= { count: 0, minutes: 0, details: [] });
      day.count++;
      day.minutes += r.minutes;
      const { date: _date, ...detail } = r;
      day.details.push(detail);
      rangeTotals.activities++;
      if (practice) {
        rangeTotals.sessions++;
        rangeTotals.practiceMinutes += r.minutes;
      }
    }
  }
  rangeTotals.activeDays = Object.keys(days).length;

  const streaks = computeStreaks(new Set(counts.keys()), today);
  let mostActiveMonth: ActivitySummary["totals"]["mostActiveMonth"] = null;
  for (const [month, v] of [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    // Ties go to the most recent month.
    if (!mostActiveMonth || v.count >= mostActiveMonth.count) {
      mostActiveMonth = { month, label: monthLabel(month), count: v.count };
    }
  }

  return {
    range,
    from,
    to: today,
    weeks: buildGraph({ days: counts, from, to: today }),
    days,
    rangeTotals,
    totals: {
      activities: sorted.length,
      sessions,
      practiceMinutes,
      practiceHours: hours(practiceMinutes),
      activeDays: counts.size,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      mostActiveMonth,
    },
    monthly: lastMonths(today, 12).map((month) => {
      const v = byMonth.get(month) ?? { count: 0, minutes: 0 };
      return { month, label: monthLabel(month), count: v.count, minutes: v.minutes, hours: hours(v.minutes) };
    }),
    byType,
    recent: sorted.slice(0, 15),
  };
}

/** Contribution graph + statistics for one member. */
export async function getMemberActivity(
  db: Executor,
  userId: string,
  opts: { range?: ActivityRange } = {},
  now = new Date(),
): Promise<ActivitySummary> {
  const rows = await db
    .select({
      id: memberActivities.id,
      type: memberActivities.type,
      description: memberActivities.description,
      minutes: memberActivities.durationMinutes,
      occurredAt: memberActivities.occurredAt,
      date: memberActivities.occurredOn,
      bandName: bands.name,
    })
    .from(memberActivities)
    .leftJoin(bands, eq(bands.id, memberActivities.bandId))
    .where(and(eq(memberActivities.userId, userId), isNull(memberActivities.revokedAt)));
  return summarize(rows, opts.range ?? "1y", now);
}

/** Same shape, from the band's own verified activity (one row per attended rehearsal / event). */
export async function getBandActivity(
  db: Executor,
  bandId: string,
  opts: { range?: ActivityRange } = {},
  now = new Date(),
): Promise<ActivitySummary> {
  const rows = await db
    .select({
      id: bandActivities.id,
      type: bandActivities.type,
      description: bandActivities.description,
      minutes: bandActivities.durationMinutes,
      occurredAt: bandActivities.occurredAt,
      date: bandActivities.occurredOn,
      attendees: bandActivities.attendees,
    })
    .from(bandActivities)
    .where(and(eq(bandActivities.bandId, bandId), isNull(bandActivities.revokedAt)));
  return summarize(rows, opts.range ?? "1y", now);
}

export type MemberStats = {
  practiceMinutes: number;
  practiceHours: number;
  sessionsAttended: number;
  activeBands: number;
  currentStreak: number;
  longestStreak: number;
  upcomingReservations: number;
  eventParticipation: number;
  thisMonth: { sessions: number; minutes: number; hours: number; activeDays: number };
};

/** Dashboard / profile stat cards. */
export async function getMemberStats(db: Executor, userId: string, now = new Date()): Promise<MemberStats> {
  const today = todayLocal(now);
  const monthStart = `${today.slice(0, 7)}-01`;
  const practice = sql`${memberActivities.type} IN ('individual_session', 'band_rehearsal')`;

  const [agg] = await db
    .select({
      practiceMinutes: sql<number>`coalesce(sum(${memberActivities.durationMinutes}) FILTER (WHERE ${practice}), 0)::int`,
      sessions: sql<number>`(count(*) FILTER (WHERE ${practice}))::int`,
      events: sql<number>`(count(*) FILTER (WHERE ${memberActivities.type} IN ('event_participation', 'performance')))::int`,
      monthSessions: sql<number>`(count(*) FILTER (WHERE ${practice} AND ${memberActivities.occurredOn} >= ${monthStart}))::int`,
      monthMinutes: sql<number>`coalesce(sum(${memberActivities.durationMinutes}) FILTER (WHERE ${practice} AND ${memberActivities.occurredOn} >= ${monthStart}), 0)::int`,
      monthDays: sql<number>`(count(DISTINCT ${memberActivities.occurredOn}) FILTER (WHERE ${memberActivities.occurredOn} >= ${monthStart}))::int`,
    })
    .from(memberActivities)
    .where(and(eq(memberActivities.userId, userId), isNull(memberActivities.revokedAt)));

  const dates = await db
    .selectDistinct({ date: memberActivities.occurredOn })
    .from(memberActivities)
    .where(and(eq(memberActivities.userId, userId), isNull(memberActivities.revokedAt)));
  const streaks = computeStreaks(new Set(dates.map((d) => d.date)), today);

  const [{ n: activeBands } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(eq(bandMembers.userId, userId), isNull(bandMembers.leftAt), eq(bands.status, "approved")));

  const [{ n: upcoming } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .where(
      and(
        inArray(bookings.status, ["pending", "confirmed"]),
        gt(bookings.endsAt, now),
        or(
          eq(bookings.requestedBy, userId),
          sql`EXISTS (SELECT 1 FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id} AND bp.user_id = ${userId})`,
        ),
      ),
    );

  const practiceMinutes = agg?.practiceMinutes ?? 0;
  const monthMinutes = agg?.monthMinutes ?? 0;
  return {
    practiceMinutes,
    practiceHours: hours(practiceMinutes),
    sessionsAttended: agg?.sessions ?? 0,
    activeBands,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    upcomingReservations: upcoming,
    eventParticipation: agg?.events ?? 0,
    thisMonth: {
      sessions: agg?.monthSessions ?? 0,
      minutes: monthMinutes,
      hours: hours(monthMinutes),
      activeDays: agg?.monthDays ?? 0,
    },
  };
}

/** Per-user daily verified-activity counts since `since` (one query for any number of users). */
export async function dailyCounts(
  db: Executor,
  userIds: string[],
  since: LocalDate,
): Promise<Record<string, Record<LocalDate, number>>> {
  const out: Record<string, Record<LocalDate, number>> = {};
  for (const id of userIds) out[id] = {};
  if (userIds.length === 0) return out;
  const rows = await db
    .select({
      userId: memberActivities.userId,
      date: memberActivities.occurredOn,
      count: sql<number>`count(*)::int`,
    })
    .from(memberActivities)
    .where(
      and(
        inArray(memberActivities.userId, userIds),
        isNull(memberActivities.revokedAt),
        gte(memberActivities.occurredOn, since),
      ),
    )
    .groupBy(memberActivities.userId, memberActivities.occurredOn)
    .orderBy(asc(memberActivities.occurredOn));
  for (const r of rows) (out[r.userId] ??= {})[r.date] = r.count;
  return out;
}

export type MiniActivity = {
  from: LocalDate;
  to: LocalDate;
  /** userId → sparse day → count. Feed into buildGraph({ days, from, to }). */
  byUser: Record<string, Record<LocalDate, number>>;
};

/** Compact graphs for directory / discovery cards: the last `weeks` weeks for many users at once. */
export async function getMiniActivity(db: Executor, userIds: string[], weeks = 12, now = new Date()): Promise<MiniActivity> {
  const to = todayLocal(now);
  const from = addDays(to, -(weeks * 7 - 1));
  return { from, to, byUser: await dailyCounts(db, userIds, from) };
}

/** Most recent verified activity across the club (admin dashboard / feeds). */
export async function recentClubActivity(db: Executor, limit = 20) {
  return db
    .select({
      id: memberActivities.id,
      userId: memberActivities.userId,
      type: memberActivities.type,
      description: memberActivities.description,
      minutes: memberActivities.durationMinutes,
      occurredAt: memberActivities.occurredAt,
      bandName: bands.name,
    })
    .from(memberActivities)
    .leftJoin(bands, eq(bands.id, memberActivities.bandId))
    .where(isNull(memberActivities.revokedAt))
    .orderBy(desc(memberActivities.occurredAt))
    .limit(Math.min(limit, 100));
}
