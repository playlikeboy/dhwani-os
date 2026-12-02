import "server-only";
import { inArray } from "drizzle-orm";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { parsePeriodFilter, type Period } from "@/lib/periods";
import { batchBadge } from "@/lib/utils";
import type { Actor } from "@/server/actor";
import {
  getBandLeaderboard,
  getBookingPatterns,
  getClubOverview,
  getMemberHighlights,
  getMemberLeaderboard,
  getMonthlyTrends,
  getMyAnalytics,
  getTopBookingBand,
  periodFor,
} from "@/server/services/analytics";

export type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export function filterFrom(sp: SearchParams) {
  return parsePeriodFilter({ period: one(sp.period), from: one(sp.from), to: one(sp.to) }, "month");
}

/** Same-length window immediately before the elapsed part of `period` — a like-for-like comparison. */
export function previousPeriod(period: Period, now = new Date()): Period | null {
  if (period.kind === "all") return null;
  const end = period.to > now ? now : period.to;
  const span = end.getTime() - period.from.getTime();
  if (span <= 0) return null;
  return { kind: "custom", from: new Date(period.from.getTime() - span), to: period.from, label: "previous period" };
}

/** Batch badges (public) for a list of members. */
export async function batchesFor(userIds: string[]): Promise<Record<string, string | null>> {
  if (userIds.length === 0) return {};
  const rows = await db
    .select({ userId: userProfiles.userId, entryYear: userProfiles.entryYear })
    .from(userProfiles)
    .where(inArray(userProfiles.userId, userIds));
  return Object.fromEntries(rows.map((r) => [r.userId, batchBadge(r.entryYear)]));
}

export async function loadAnalytics(actor: Actor, sp: SearchParams) {
  const filter = filterFrom(sp);
  const period = await periodFor(db, filter);
  const prev = previousPeriod(period);
  const [overview, prevOverview, patterns, trends, bands, prevBands, members, prevMembers, highlights, mine, topBooking] =
    await Promise.all([
      getClubOverview(db, actor, period),
      prev ? getClubOverview(db, actor, prev) : Promise.resolve(null),
      getBookingPatterns(db, actor, period),
      getMonthlyTrends(db, actor, 12),
      getBandLeaderboard(db, actor, period, 10),
      prev ? getBandLeaderboard(db, actor, prev, 50) : Promise.resolve([]),
      getMemberLeaderboard(db, actor, period, 10),
      prev ? getMemberLeaderboard(db, actor, prev, 100) : Promise.resolve([]),
      getMemberHighlights(db, actor, period),
      getMyAnalytics(db, actor, period),
      getTopBookingBand(db, actor, period),
    ]);
  const prevBandRank = Object.fromEntries(prevBands.map((b) => [b.bandId, b.rank]));
  const prevMemberRank = Object.fromEntries(prevMembers.map((m) => [m.userId, m.rank]));
  const ids = new Set<string>(members.map((m) => m.userId));
  for (const h of [highlights.mostActive, highlights.mostHours, highlights.highestAttendance, highlights.mostConsistent, highlights.mostCollaborative])
    if (h) ids.add(h.userId);
  for (const r of highlights.byRole) ids.add(r.member.userId);
  const batches = await batchesFor([...ids]);
  return {
    filter,
    period: { kind: period.kind, from: period.from, to: period.to, label: period.label },
    hasPrevious: prev !== null,
    overview,
    prevOverview,
    patterns,
    trends,
    bands: bands.map((b) => ({ ...b, prevRank: prevBandRank[b.bandId] ?? null })),
    members: members.map((m) => ({ ...m, prevRank: prevMemberRank[m.userId] ?? null, batch: batches[m.userId] ?? null })),
    highlights,
    batches,
    mine,
    topBooking,
  };
}

export type AnalyticsData = Awaited<ReturnType<typeof loadAnalytics>>;
