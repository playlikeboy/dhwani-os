/**
 * Analytics — every number here is aggregated from real rows at request time.
 *
 * Vocabulary (kept distinct on purpose):
 *   booking            a reservation, in any status. Cheap to create.
 *   attended session   a non-cancelled booking with ≥ 1 verified attendance row.
 *   verified activity  member_activities / band_activities rows, which are written only
 *                      by check-in, admin confirmation or event attendance.
 *
 * Anti-spam design of the leaderboards
 *   Scores are built ONLY from verified activity. The raw number of bookings a member or
 *   band creates never enters a score, so reserving the room without showing up earns
 *   nothing — and every no-show subtracts NO_SHOW_PENALTY, so it actively costs rank.
 *   Hours are weighted below sessions so that one marathon slot cannot beat regular
 *   practice, and consistency (distinct active weeks / streak days) is rewarded directly.
 */
import { sql, type SQL } from "drizzle-orm";
import type { Executor } from "@/db";
import { fitsAvailability, mergeWindows, splitByLocalDay, WEEKDAY_NAMES, type WeeklyWindow } from "@/lib/availability";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { toCsv } from "@/lib/csv";
import type { Permission } from "@/lib/permissions";
import { resolvePeriod, weeksIn, PeriodError, type Period, type PeriodFilter } from "@/lib/periods";
import { CLUB_TZ, addDays, diffDays } from "@/lib/time";
import { assertActiveMember, assertCan, can, type Actor } from "../actor";
import { forbidden, invalid } from "../errors";
import { getSettings } from "../settings";

/* ───────────────────────── Scoring weights ───────────────────────── */

export const SCORE_WEIGHTS = {
  /** Per attended session. */
  session: 10,
  /** Per attended hour (deliberately < session: showing up often beats one long slot). */
  hour: 4,
  /** Members: per distinct active day. */
  activeDay: 2,
  /** Members: per day of the longest streak inside the period. */
  streakDay: 3,
  /** Bands: multiplied by consistency (0–1 share of weeks with a rehearsal). */
  consistency: 40,
  /** Per event taken part in / performed at. */
  event: 15,
  /** Members: per distinct person or band played with. */
  collaborator: 1,
  /** Subtracted per no-show. Larger than one session, so a no-show is never "worth it". */
  noShowPenalty: 12,
} as const;

const TZ = sql.raw(`'${CLUB_TZ}'`);
const round1 = (n: number) => Math.round(n * 10) / 10;
const ratio = (num: number, den: number) => (den > 0 ? Math.min(1, Math.max(0, num / den)) : 0);
const iso = (d: Date) => d.toISOString();

async function rows<T extends Record<string, unknown>>(db: Executor, query: SQL): Promise<T[]> {
  const res = await db.execute(query);
  return res.rows as unknown as T[];
}

/** `col >= from AND col < to` */
const within = (col: SQL, p: { from: Date; to: Date }) =>
  sql`${col} >= ${iso(p.from)}::timestamptz AND ${col} < ${iso(p.to)}::timestamptz`;

/** A booking that really happened: not cancelled/declined/no-show and someone was verified present. */
const ATTENDED = sql`b.status IN ('completed', 'confirmed') AND EXISTS (SELECT 1 FROM booking_attendance ba WHERE ba.booking_id = b.id)`;
const MINUTES = sql`EXTRACT(EPOCH FROM (b.ends_at - b.starts_at)) / 60.0`;
const SESSION_TYPES = sql`('individual_session', 'band_rehearsal')`;
const EVENT_TYPES = sql`('event_participation', 'performance')`;

function assertAnalyticsAdmin(viewer: Actor) {
  assertCan(viewer, "analytics.view");
}

/** Resolve a filter against the club calendar stored in settings. */
export async function periodFor(db: Executor, filter: PeriodFilter, now: Date = new Date()): Promise<Period> {
  const { club } = await getSettings(db);
  try {
    return resolvePeriod(filter, club, now);
  } catch (err) {
    if (err instanceof PeriodError) throw invalid(err.message);
    throw err;
  }
}

/**
 * The span that actually contains data. "All time" starts at the first recorded booking or
 * activity rather than 1970, and ratios never count time that has not happened yet.
 */
async function effectiveRange(db: Executor, period: Period, now: Date): Promise<{ from: Date; to: Date }> {
  const to = period.to > now ? now : period.to;
  if (period.kind !== "all") return { from: period.from, to: to > period.from ? to : period.from };
  const [r] = await rows<{ first: Date | null }>(
    db,
    sql`SELECT LEAST((SELECT min(starts_at) FROM bookings), (SELECT min(occurred_at) FROM member_activities)) AS first`,
  );
  const first = r?.first ? new Date(r.first) : to;
  return { from: first < to ? first : to, to };
}

/* ───────────────────────── Club overview ───────────────────────── */

export type ClubOverview = {
  period: { from: Date; to: Date; label: string };
  activeMembers: number;
  approvedBands: number;
  /** Reservations whose start falls in the period, in any status. */
  totalBookings: number;
  /** Bookings that were actually attended (verified). */
  completedSessions: number;
  cancelledBookings: number;
  noShows: number;
  /** Room-hours of attended sessions (each session counted once). */
  practiceHours: number;
  /** Person-hours of verified activity (a 2h rehearsal with 4 people = 8). */
  memberHours: number;
  /** Booked (attended or still confirmed) minutes ÷ bookable minutes. 0–1. */
  roomUtilization: number;
  bookedHours: number;
  availableHours: number;
  /** cancelled ÷ all bookings. 0–1. */
  cancellationRate: number;
  /** no-shows ÷ (attended + no-shows). 0–1. */
  noShowRate: number;
  /** Distinct members with verified event participation. */
  eventParticipation: number;
  eventsHeld: number;
  /** Pending + confirmed bookings that have not started yet (independent of the period). */
  upcomingBookings: number;
};

export async function getClubOverview(
  db: Executor,
  viewer: Actor,
  period: Period,
  now: Date = new Date(),
): Promise<ClubOverview> {
  assertActiveMember(viewer);
  const [counts] = await rows<{
    active_members: number;
    approved_bands: number;
    total: number;
    attended: number;
    cancelled: number;
    no_show: number;
    practice_minutes: number;
    booked_minutes: number;
    member_minutes: number;
    event_members: number;
    events_held: number;
    upcoming: number;
  }>(
    db,
    sql`
    WITH b AS (SELECT * FROM bookings b WHERE ${within(sql`b.starts_at`, period)})
    SELECT
      (SELECT count(*)::int FROM club_memberships WHERE status = 'active') AS active_members,
      (SELECT count(*)::int FROM bands WHERE status = 'approved') AS approved_bands,
      (SELECT count(*)::int FROM b) AS total,
      (SELECT count(*)::int FROM b WHERE ${ATTENDED}) AS attended,
      (SELECT count(*)::int FROM b WHERE b.status = 'cancelled') AS cancelled,
      (SELECT count(*)::int FROM b WHERE b.status = 'no_show') AS no_show,
      (SELECT COALESCE(sum(${MINUTES}), 0)::float8 FROM b WHERE ${ATTENDED}) AS practice_minutes,
      (SELECT COALESCE(sum(${MINUTES}), 0)::float8 FROM b WHERE (${ATTENDED}) OR b.status = 'confirmed') AS booked_minutes,
      (SELECT COALESCE(sum(ma.duration_minutes), 0)::float8 FROM member_activities ma
         WHERE ma.revoked_at IS NULL AND ${within(sql`ma.occurred_at`, period)}) AS member_minutes,
      (SELECT count(DISTINCT ma.user_id)::int FROM member_activities ma
         WHERE ma.revoked_at IS NULL AND ma.type IN ${EVENT_TYPES} AND ${within(sql`ma.occurred_at`, period)}) AS event_members,
      (SELECT count(*)::int FROM events e
         WHERE e.status IN ('published', 'completed') AND ${within(sql`e.starts_at`, period)} AND e.starts_at <= ${iso(now)}::timestamptz) AS events_held,
      (SELECT count(*)::int FROM bookings u
         WHERE u.status IN ('pending', 'confirmed') AND u.starts_at >= ${iso(now)}::timestamptz) AS upcoming
  `,
  );
  const c = counts!;
  const availableMinutes = await availableMinutesIn(db, period, now);
  return {
    period: { from: period.from, to: period.to, label: period.label },
    activeMembers: c.active_members,
    approvedBands: c.approved_bands,
    totalBookings: c.total,
    completedSessions: c.attended,
    cancelledBookings: c.cancelled,
    noShows: c.no_show,
    practiceHours: round1(c.practice_minutes / 60),
    memberHours: round1(c.member_minutes / 60),
    roomUtilization: ratio(c.booked_minutes, availableMinutes),
    bookedHours: round1(c.booked_minutes / 60),
    availableHours: round1(availableMinutes / 60),
    cancellationRate: ratio(c.cancelled, c.total),
    noShowRate: ratio(c.no_show, c.attended + c.no_show),
    eventParticipation: c.event_members,
    eventsHeld: c.events_held,
    upcomingBookings: c.upcoming,
  };
}

/**
 * Bookable minutes across active rooms in the period: weekly availability windows applied
 * day by day (Asia/Kolkata), minus maintenance blocks. "All time" starts at the first booking.
 */
async function availableMinutesIn(db: Executor, period: Period, now: Date): Promise<number> {
  let from = period.from;
  let to = period.to;
  if (period.kind === "all") {
    const [r] = await rows<{ first: Date | null }>(db, sql`SELECT min(starts_at) AS first FROM bookings`);
    if (!r?.first) return 0;
    from = new Date(r.first);
    to = now;
  }
  if (!(to > from)) return 0;

  const windowRows = await rows<{ room_id: string; weekday: number; start_minute: number; end_minute: number }>(
    db,
    sql`SELECT ra.room_id, ra.weekday, ra.start_minute, ra.end_minute
        FROM room_availability ra JOIN rooms r ON r.id = ra.room_id WHERE r.is_active`,
  );
  const byRoom = new Map<string, WeeklyWindow[]>();
  for (const w of windowRows) {
    const list = byRoom.get(w.room_id) ?? [];
    list.push({ weekday: w.weekday, startMinute: w.start_minute, endMinute: w.end_minute });
    byRoom.set(w.room_id, list);
  }
  const blocks = await rows<{ room_id: string; starts_at: Date; ends_at: Date }>(
    db,
    sql`SELECT room_id, starts_at, ends_at FROM room_blocks
        WHERE cancelled_at IS NULL AND starts_at < ${iso(to)}::timestamptz AND ends_at > ${iso(from)}::timestamptz`,
  );

  const openMinutes = (start: Date, end: Date, merged: Map<number, Array<[number, number]>>) => {
    let total = 0;
    for (const seg of splitByLocalDay(start, end)) {
      for (const [s, e] of merged.get(seg.weekday) ?? []) {
        total += Math.max(0, Math.min(e, seg.endMinute) - Math.max(s, seg.startMinute));
      }
    }
    return total;
  };

  let total = 0;
  for (const [roomId, windows] of byRoom) {
    const merged = mergeWindows(windows);
    let roomTotal = openMinutes(from, to, merged);
    for (const b of blocks) {
      if (b.room_id !== roomId) continue;
      const s = new Date(Math.max(new Date(b.starts_at).getTime(), from.getTime()));
      const e = new Date(Math.min(new Date(b.ends_at).getTime(), to.getTime()));
      if (e > s) roomTotal -= openMinutes(s, e, merged);
    }
    total += Math.max(0, roomTotal);
  }
  return total;
}

/* ───────────────────────── Booking patterns ───────────────────────── */

export type BookingPatterns = {
  byWeekday: Array<{ weekday: number; label: string; bookings: number; attended: number }>;
  byHour: Array<{ hour: number; bookings: number; attended: number }>;
  /** [weekday 0=Sun][hour 0–23] → bookings that started then (cancelled/declined excluded). */
  heatmap: number[][];
  /** Same shape, attended sessions only. */
  attendedHeatmap: number[][];
  busiestWeekday: number | null;
  busiestHour: number | null;
};

export async function getBookingPatterns(db: Executor, viewer: Actor, period: Period): Promise<BookingPatterns> {
  assertActiveMember(viewer);
  const cells = await rows<{ dow: number; hour: number; bookings: number; attended: number }>(
    db,
    sql`
    SELECT EXTRACT(DOW FROM b.starts_at AT TIME ZONE ${TZ})::int AS dow,
           EXTRACT(HOUR FROM b.starts_at AT TIME ZONE ${TZ})::int AS hour,
           count(*)::int AS bookings,
           (count(*) FILTER (WHERE ${ATTENDED}))::int AS attended
    FROM bookings b
    WHERE ${within(sql`b.starts_at`, period)} AND b.status NOT IN ('cancelled', 'declined')
    GROUP BY 1, 2`,
  );
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const attendedHeatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const byWeekday = WEEKDAY_NAMES.map((label, weekday) => ({ weekday, label, bookings: 0, attended: 0 }));
  const byHour = Array.from({ length: 24 }, (_, hour) => ({ hour, bookings: 0, attended: 0 }));
  for (const c of cells) {
    heatmap[c.dow]![c.hour] = c.bookings;
    attendedHeatmap[c.dow]![c.hour] = c.attended;
    byWeekday[c.dow]!.bookings += c.bookings;
    byWeekday[c.dow]!.attended += c.attended;
    byHour[c.hour]!.bookings += c.bookings;
    byHour[c.hour]!.attended += c.attended;
  }
  const top = <T extends { bookings: number }>(list: T[]) =>
    list.reduce<T | null>((best, x) => (x.bookings > (best?.bookings ?? 0) ? x : best), null);
  return {
    byWeekday,
    byHour,
    heatmap,
    attendedHeatmap,
    busiestWeekday: top(byWeekday)?.weekday ?? null,
    busiestHour: top(byHour)?.hour ?? null,
  };
}

/* ───────────────────────── Monthly trends ───────────────────────── */

export type MonthlyTrend = {
  /** YYYY-MM (Asia/Kolkata) */
  month: string;
  label: string;
  bookings: number;
  completedSessions: number;
  practiceHours: number;
  activeMembers: number;
  newMembers: number;
};

export async function getMonthlyTrends(
  db: Executor,
  viewer: Actor,
  months = 12,
  now: Date = new Date(),
): Promise<MonthlyTrend[]> {
  assertActiveMember(viewer);
  const n = Math.min(60, Math.max(1, Math.floor(months)));
  const local = (col: SQL) => sql`date_trunc('month', ${col} AT TIME ZONE ${TZ})`;
  const data = await rows<{
    ym: string;
    label: string;
    bookings: number;
    attended: number;
    minutes: number;
    active_members: number;
    new_members: number;
  }>(
    db,
    sql`
    WITH m AS (
      SELECT generate_series(
        date_trunc('month', ${iso(now)}::timestamptz AT TIME ZONE ${TZ}) - make_interval(months => ${n - 1}),
        date_trunc('month', ${iso(now)}::timestamptz AT TIME ZONE ${TZ}),
        interval '1 month') AS month
    )
    SELECT to_char(m.month, 'YYYY-MM') AS ym,
           to_char(m.month, 'Mon YY') AS label,
           (SELECT count(*)::int FROM bookings b WHERE ${local(sql`b.starts_at`)} = m.month) AS bookings,
           (SELECT count(*)::int FROM bookings b WHERE ${local(sql`b.starts_at`)} = m.month AND ${ATTENDED}) AS attended,
           (SELECT COALESCE(sum(${MINUTES}), 0)::float8 FROM bookings b
              WHERE ${local(sql`b.starts_at`)} = m.month AND ${ATTENDED}) AS minutes,
           (SELECT count(DISTINCT ma.user_id)::int FROM member_activities ma
              WHERE ma.revoked_at IS NULL AND ${local(sql`ma.occurred_at`)} = m.month) AS active_members,
           (SELECT count(*)::int FROM club_memberships cm
              WHERE cm.joined_at IS NOT NULL AND ${local(sql`cm.joined_at`)} = m.month) AS new_members
    FROM m ORDER BY m.month`,
  );
  return data.map((d) => ({
    month: d.ym,
    label: d.label,
    bookings: d.bookings,
    completedSessions: d.attended,
    practiceHours: round1(d.minutes / 60),
    activeMembers: d.active_members,
    newMembers: d.new_members,
  }));
}

/* ───────────────────────── Band leaderboard ───────────────────────── */

export type BandStanding = {
  rank: number;
  bandId: string;
  name: string;
  slug: string;
  primaryGenre: string;
  accentColor: string;
  logoUrl: string | null;
  memberCount: number;
  /** Reservations made in the band's name. Shown for context; NOT part of the score. */
  bookingCount: number;
  /** Rehearsals with verified attendance. */
  attendedSessions: number;
  attendedHours: number;
  /** Share of weeks in the period with ≥ 1 attended rehearsal. 0–1. */
  consistency: number;
  activeWeeks: number;
  eventParticipation: number;
  noShows: number;
  score: number;
};

export function bandScore(s: {
  attendedSessions: number;
  attendedHours: number;
  consistency: number;
  eventParticipation: number;
  noShows: number;
}): number {
  return round1(
    s.attendedSessions * SCORE_WEIGHTS.session +
      s.attendedHours * SCORE_WEIGHTS.hour +
      s.consistency * SCORE_WEIGHTS.consistency +
      s.eventParticipation * SCORE_WEIGHTS.event -
      s.noShows * SCORE_WEIGHTS.noShowPenalty,
  );
}

export async function getBandLeaderboard(
  db: Executor,
  viewer: Actor,
  period: Period,
  limit = 10,
  now: Date = new Date(),
): Promise<BandStanding[]> {
  assertActiveMember(viewer);
  const range = await effectiveRange(db, period, now);
  const weeks = weeksIn(range.from, range.to);
  const data = await rows<{
    id: string;
    name: string;
    slug: string;
    primary_genre: string;
    accent_color: string;
    logo_url: string | null;
    member_count: number;
    booking_count: number;
    no_shows: number;
    sessions: number;
    minutes: number;
    active_weeks: number;
    events: number;
  }>(
    db,
    sql`
    SELECT bd.id, bd.name, bd.slug, bd.primary_genre, bd.accent_color, bd.logo_url,
      (SELECT count(*)::int FROM band_members bm WHERE bm.band_id = bd.id AND bm.left_at IS NULL) AS member_count,
      (SELECT count(*)::int FROM bookings b
         WHERE b.band_id = bd.id AND b.status <> 'declined' AND ${within(sql`b.starts_at`, period)}) AS booking_count,
      (SELECT count(*)::int FROM bookings b
         WHERE b.band_id = bd.id AND b.status = 'no_show' AND ${within(sql`b.starts_at`, period)}) AS no_shows,
      COALESCE(act.sessions, 0)::int AS sessions,
      COALESCE(act.minutes, 0)::float8 AS minutes,
      COALESCE(act.active_weeks, 0)::int AS active_weeks,
      (SELECT count(DISTINCT x.event_id)::int FROM (
          SELECT ba.event_id FROM band_activities ba
            WHERE ba.band_id = bd.id AND ba.event_id IS NOT NULL AND ba.revoked_at IS NULL
              AND ${within(sql`ba.occurred_at`, period)}
          UNION
          SELECT ep.event_id FROM event_participants ep JOIN events e ON e.id = ep.event_id
            WHERE ep.band_id = bd.id AND ep.attended AND ${within(sql`e.starts_at`, period)}
        ) x) AS events
    FROM bands bd
    LEFT JOIN LATERAL (
      SELECT count(*) AS sessions, sum(ba.duration_minutes) AS minutes,
             count(DISTINCT to_char(ba.occurred_on, 'IYYY-IW')) AS active_weeks
      FROM band_activities ba
      WHERE ba.band_id = bd.id AND ba.type = 'band_rehearsal' AND ba.booking_id IS NOT NULL
        AND ba.revoked_at IS NULL AND ${within(sql`ba.occurred_at`, period)}
    ) act ON true
    WHERE bd.status = 'approved'`,
  );
  const standings = data.map((d) => {
    const base = {
      attendedSessions: d.sessions,
      attendedHours: round1(d.minutes / 60),
      consistency: ratio(d.active_weeks, weeks),
      eventParticipation: d.events,
      noShows: d.no_shows,
    };
    return {
      rank: 0,
      bandId: d.id,
      name: d.name,
      slug: d.slug,
      primaryGenre: d.primary_genre,
      accentColor: d.accent_color,
      logoUrl: d.logo_url,
      memberCount: d.member_count,
      bookingCount: d.booking_count,
      activeWeeks: d.active_weeks,
      ...base,
      score: bandScore(base),
    };
  });
  standings.sort(
    (a, b) => b.score - a.score || b.attendedHours - a.attendedHours || a.name.localeCompare(b.name),
  );
  standings.forEach((s, i) => (s.rank = i + 1));
  return standings.slice(0, Math.max(1, limit));
}

/** Which band reserves the room most often — a booking statistic, explicitly not a ranking of merit. */
export async function getTopBookingBand(db: Executor, viewer: Actor, period: Period) {
  assertActiveMember(viewer);
  const [r] = await rows<{ id: string; name: string; slug: string; bookings: number; attended: number }>(
    db,
    sql`
    SELECT bd.id, bd.name, bd.slug, count(*)::int AS bookings, (count(*) FILTER (WHERE ${ATTENDED}))::int AS attended
    FROM bookings b JOIN bands bd ON bd.id = b.band_id
    WHERE bd.status = 'approved' AND b.status <> 'declined' AND ${within(sql`b.starts_at`, period)}
    GROUP BY bd.id ORDER BY bookings DESC, bd.name LIMIT 1`,
  );
  return r
    ? { bandId: r.id, name: r.name, slug: r.slug, bookingCount: r.bookings, attendedSessions: r.attended }
    : null;
}

/* ───────────────────────── Member leaderboard ───────────────────────── */

export type MemberStanding = {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  primaryRole: MusicalRole;
  academicYear: number | null;
  /** Practice sessions attended (verified). */
  sessions: number;
  practiceHours: number;
  events: number;
  activeDays: number;
  /** Longest run of consecutive active days inside the period. */
  longestStreak: number;
  /** Distinct other people they shared an attended session with. */
  collaborators: number;
  /** Distinct bands they rehearsed or performed with. */
  bands: number;
  /** Bookings they requested that ended as a no-show. */
  noShows: number;
  score: number;
};

export function memberScore(s: {
  sessions: number;
  practiceHours: number;
  events: number;
  activeDays: number;
  longestStreak: number;
  collaborators: number;
  bands: number;
  noShows: number;
}): number {
  return round1(
    s.sessions * SCORE_WEIGHTS.session +
      s.practiceHours * SCORE_WEIGHTS.hour +
      s.events * SCORE_WEIGHTS.event +
      s.activeDays * SCORE_WEIGHTS.activeDay +
      s.longestStreak * SCORE_WEIGHTS.streakDay +
      (s.collaborators + s.bands) * SCORE_WEIGHTS.collaborator -
      s.noShows * SCORE_WEIGHTS.noShowPenalty,
  );
}

/** Longest run of consecutive calendar days in an ascending list of YYYY-MM-DD strings. */
export function longestRun(days: string[]): number {
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of days) {
    if (d === prev) continue;
    run = prev !== null && diffDays(prev, d) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = d;
  }
  return best;
}

/** Full, unsliced standings. Members without any verified activity are left out. */
async function memberStandings(db: Executor, viewer: Actor, period: Period): Promise<MemberStanding[]> {
  // Members who chose "admins only" visibility stay off member-facing rankings (they still see themselves).
  const seesAll = can(viewer, "analytics.view");
  const visible = seesAll ? sql`true` : sql`(up.visibility = 'members' OR up.user_id = ${viewer.userId})`;
  const data = await rows<{
    user_id: string;
    display_name: string;
    avatar_url: string | null;
    primary_role: MusicalRole;
    academic_year: number | null;
    sessions: number;
    minutes: number;
    events: number;
    days: string[];
    bands: number;
    collaborators: number;
    no_shows: number;
  }>(
    db,
    sql`
    WITH act AS (
      SELECT ma.user_id,
        (count(*) FILTER (WHERE ma.type IN ${SESSION_TYPES}))::int AS sessions,
        COALESCE(sum(ma.duration_minutes) FILTER (WHERE ma.type IN ${SESSION_TYPES}), 0)::float8 AS minutes,
        (count(DISTINCT ma.event_id) FILTER (WHERE ma.type IN ${EVENT_TYPES}))::int AS events,
        array_agg(DISTINCT ma.occurred_on::text ORDER BY ma.occurred_on::text) AS days,
        (count(DISTINCT ma.band_id))::int AS bands
      FROM member_activities ma
      WHERE ma.revoked_at IS NULL AND ${within(sql`ma.occurred_at`, period)}
      GROUP BY ma.user_id
    ), collab AS (
      SELECT a1.user_id, count(DISTINCT a2.user_id)::int AS people
      FROM booking_attendance a1
      JOIN bookings b ON b.id = a1.booking_id AND b.status IN ('completed', 'confirmed') AND ${within(sql`b.starts_at`, period)}
      JOIN booking_attendance a2 ON a2.booking_id = a1.booking_id AND a2.user_id <> a1.user_id
      GROUP BY a1.user_id
    ), ns AS (
      SELECT b.requested_by AS user_id, count(*)::int AS n
      FROM bookings b WHERE b.status = 'no_show' AND ${within(sql`b.starts_at`, period)}
      GROUP BY b.requested_by
    )
    SELECT up.user_id, up.display_name, COALESCE(up.avatar_url, u.image) AS avatar_url, up.primary_role, up.academic_year,
           act.sessions, act.minutes, act.events, act.days, act.bands,
           COALESCE(collab.people, 0)::int AS collaborators, COALESCE(ns.n, 0)::int AS no_shows
    FROM act
    JOIN club_memberships cm ON cm.user_id = act.user_id AND cm.status = 'active'
    JOIN user_profiles up ON up.user_id = act.user_id
    JOIN users u ON u.id = act.user_id
    LEFT JOIN collab ON collab.user_id = act.user_id
    LEFT JOIN ns ON ns.user_id = act.user_id
    WHERE ${visible}`,
  );
  const standings: MemberStanding[] = data.map((d) => {
    const base = {
      sessions: d.sessions,
      practiceHours: round1(d.minutes / 60),
      events: d.events,
      activeDays: d.days.length,
      longestStreak: longestRun(d.days),
      collaborators: d.collaborators,
      bands: d.bands,
      noShows: d.no_shows,
    };
    return {
      rank: 0,
      userId: d.user_id,
      displayName: d.display_name,
      avatarUrl: d.avatar_url,
      primaryRole: d.primary_role,
      academicYear: d.academic_year,
      ...base,
      score: memberScore(base),
    };
  });
  standings.sort(
    (a, b) => b.score - a.score || b.practiceHours - a.practiceHours || a.displayName.localeCompare(b.displayName),
  );
  standings.forEach((s, i) => (s.rank = i + 1));
  return standings;
}

export async function getMemberLeaderboard(
  db: Executor,
  viewer: Actor,
  period: Period,
  limit = 10,
): Promise<MemberStanding[]> {
  assertActiveMember(viewer);
  return (await memberStandings(db, viewer, period)).slice(0, Math.max(1, limit));
}

export type MemberHighlights = {
  mostActive: MemberStanding | null;
  mostHours: MemberStanding | null;
  highestAttendance: MemberStanding | null;
  mostConsistent: MemberStanding | null;
  mostCollaborative: MemberStanding | null;
  byRole: Array<{ role: MusicalRole; label: string; member: MemberStanding }>;
};

export async function getMemberHighlights(db: Executor, viewer: Actor, period: Period): Promise<MemberHighlights> {
  assertActiveMember(viewer);
  const all = await memberStandings(db, viewer, period);
  // `all` is already ranked, so ties resolve to the better overall rank.
  const best = (metric: (m: MemberStanding) => number) =>
    all.reduce<MemberStanding | null>((top, m) => (metric(m) > (top ? metric(top) : 0) ? m : top), null);
  const byRole = new Map<MusicalRole, MemberStanding>();
  for (const m of all) if (m.score > 0 && !byRole.has(m.primaryRole)) byRole.set(m.primaryRole, m);
  return {
    mostActive: all[0] && all[0].score > 0 ? all[0] : null,
    mostHours: best((m) => m.practiceHours),
    highestAttendance: best((m) => m.sessions),
    mostConsistent: best((m) => m.longestStreak * 1000 + m.activeDays),
    mostCollaborative: best((m) => m.collaborators + m.bands),
    byRole: [...byRole].map(([role, member]) => ({ role, label: ROLE_LABELS[role], member })),
  };
}

/* ───────────────────────── Personal analytics ───────────────────────── */

export type MyAnalytics = {
  sessions: number;
  practiceHours: number;
  events: number;
  activeDays: number;
  longestStreak: number;
  noShows: number;
  score: number;
  /** 1-based position among active members with verified activity; null if none yet. */
  rank: number | null;
  rankedMembers: number;
  byWeekday: Array<{ weekday: number; label: string; sessions: number; hours: number }>;
  /** Solo practice has bandId = null. */
  bandSplit: Array<{ bandId: string | null; name: string; sessions: number; hours: number }>;
};

export async function getMyAnalytics(db: Executor, viewer: Actor, period: Period): Promise<MyAnalytics> {
  assertActiveMember(viewer);
  // Rank against everyone (hidden members still occupy their place; only their identity is private).
  const everyone = await memberStandings(db, { ...viewer, permissions: new Set<Permission>(["analytics.view"]) }, period);
  const me = everyone.find((m) => m.userId === viewer.userId) ?? null;

  const weekdayRows = await rows<{ dow: number; sessions: number; minutes: number }>(
    db,
    sql`
    SELECT EXTRACT(DOW FROM ma.occurred_on)::int AS dow, count(*)::int AS sessions,
           COALESCE(sum(ma.duration_minutes), 0)::float8 AS minutes
    FROM member_activities ma
    WHERE ma.user_id = ${viewer.userId} AND ma.revoked_at IS NULL AND ma.type IN ${SESSION_TYPES}
      AND ${within(sql`ma.occurred_at`, period)}
    GROUP BY 1`,
  );
  const byWeekday = WEEKDAY_NAMES.map((label, weekday) => ({ weekday, label, sessions: 0, hours: 0 }));
  for (const r of weekdayRows) {
    byWeekday[r.dow]!.sessions = r.sessions;
    byWeekday[r.dow]!.hours = round1(r.minutes / 60);
  }

  const split = await rows<{ band_id: string | null; name: string | null; sessions: number; minutes: number }>(
    db,
    sql`
    SELECT ma.band_id, bd.name, count(*)::int AS sessions, COALESCE(sum(ma.duration_minutes), 0)::float8 AS minutes
    FROM member_activities ma LEFT JOIN bands bd ON bd.id = ma.band_id
    WHERE ma.user_id = ${viewer.userId} AND ma.revoked_at IS NULL AND ma.type IN ${SESSION_TYPES}
      AND ${within(sql`ma.occurred_at`, period)}
    GROUP BY ma.band_id, bd.name ORDER BY sessions DESC`,
  );

  return {
    sessions: me?.sessions ?? 0,
    practiceHours: me?.practiceHours ?? 0,
    events: me?.events ?? 0,
    activeDays: me?.activeDays ?? 0,
    longestStreak: me?.longestStreak ?? 0,
    noShows: me?.noShows ?? 0,
    score: me?.score ?? 0,
    rank: me?.rank ?? null,
    rankedMembers: everyone.length,
    byWeekday,
    bandSplit: split.map((s) => ({
      bandId: s.band_id,
      name: s.band_id ? (s.name ?? "Band") : "Solo practice",
      sessions: s.sessions,
      hours: round1(s.minutes / 60),
    })),
  };
}

/* ───────────────────────── Admin dashboard ───────────────────────── */

export type RoomStatus = {
  roomId: string;
  roomName: string;
  state: "in_use" | "maintenance" | "free" | "closed";
  /** What is happening right now, if anything. */
  current: { bookingId: string | null; title: string; who: string | null; endsAt: Date } | null;
  /** When the current free spell ends (next booking or block). null = nothing scheduled. */
  freeUntil: Date | null;
  next: { bookingId: string; title: string; startsAt: Date } | null;
};

export async function getRoomStatus(db: Executor, viewer: Actor, now: Date = new Date()): Promise<RoomStatus | null> {
  assertActiveMember(viewer);
  const [room] = await rows<{ id: string; name: string }>(
    db,
    sql`SELECT id, name FROM rooms WHERE is_active ORDER BY created_at LIMIT 1`,
  );
  if (!room) return null;
  const t = sql`${iso(now)}::timestamptz`;
  const [current] = await rows<{ id: string; title: string; who: string | null; ends_at: Date }>(
    db,
    sql`
    SELECT b.id, b.title, COALESCE(bd.name, up.display_name, u.name) AS who, b.ends_at
    FROM bookings b
    JOIN users u ON u.id = b.requested_by
    LEFT JOIN user_profiles up ON up.user_id = b.requested_by
    LEFT JOIN bands bd ON bd.id = b.band_id
    WHERE b.room_id = ${room.id} AND b.status = 'confirmed' AND b.starts_at <= ${t} AND b.ends_at > ${t}
    ORDER BY b.starts_at LIMIT 1`,
  );
  const [block] = await rows<{ reason: string; ends_at: Date }>(
    db,
    sql`SELECT reason, ends_at FROM room_blocks
        WHERE room_id = ${room.id} AND cancelled_at IS NULL AND starts_at <= ${t} AND ends_at > ${t}
        ORDER BY ends_at DESC LIMIT 1`,
  );
  const [next] = await rows<{ id: string; title: string; starts_at: Date }>(
    db,
    sql`SELECT id, title, starts_at FROM bookings
        WHERE room_id = ${room.id} AND status = 'confirmed' AND starts_at > ${t}
        ORDER BY starts_at LIMIT 1`,
  );
  const [nextBlock] = await rows<{ starts_at: Date }>(
    db,
    sql`SELECT starts_at FROM room_blocks
        WHERE room_id = ${room.id} AND cancelled_at IS NULL AND starts_at > ${t} ORDER BY starts_at LIMIT 1`,
  );
  const base = {
    roomId: room.id,
    roomName: room.name,
    next: next ? { bookingId: next.id, title: next.title, startsAt: new Date(next.starts_at) } : null,
  };
  if (block) {
    return {
      ...base,
      state: "maintenance",
      current: { bookingId: null, title: block.reason, who: null, endsAt: new Date(block.ends_at) },
      freeUntil: null,
    };
  }
  if (current) {
    return {
      ...base,
      state: "in_use",
      current: { bookingId: current.id, title: current.title, who: current.who, endsAt: new Date(current.ends_at) },
      freeUntil: null,
    };
  }
  const windows = await rows<{ weekday: number; start_minute: number; end_minute: number }>(
    db,
    sql`SELECT weekday, start_minute, end_minute FROM room_availability WHERE room_id = ${room.id}`,
  );
  const open = fitsAvailability(
    now,
    new Date(now.getTime() + 60_000),
    windows.map((w) => ({ weekday: w.weekday, startMinute: w.start_minute, endMinute: w.end_minute })),
  );
  const upcoming = [next?.starts_at, nextBlock?.starts_at].filter(Boolean).map((d) => new Date(d as Date).getTime());
  return {
    ...base,
    state: open ? "free" : "closed",
    current: null,
    freeUntil: upcoming.length ? new Date(Math.min(...upcoming)) : null,
  };
}

export type AdminDashboard = {
  pendingMembers: {
    count: number;
    items: Array<{ userId: string; displayName: string; email: string; primaryRole: MusicalRole; appliedAt: Date }>;
  };
  pendingBands: { count: number; items: Array<{ bandId: string; name: string; slug: string; createdAt: Date }> };
  pendingBookings: { count: number; items: Array<{ bookingId: string; title: string; who: string; startsAt: Date }> };
  upcomingReservations: Array<{
    bookingId: string;
    title: string;
    type: "individual" | "band";
    who: string;
    startsAt: Date;
    endsAt: Date;
    status: string;
  }>;
  room: RoomStatus | null;
  mostActiveMembers: MemberStanding[];
  mostActiveBands: BandStanding[];
  roomUtilization: number;
  recentModeration: Array<{
    id: string;
    type: string;
    reason: string;
    member: string;
    by: string;
    createdAt: Date;
    endsAt: Date | null;
    reversed: boolean;
  }>;
  recentActivity: Array<{
    id: number;
    action: string;
    entityType: string;
    entityId: string | null;
    actor: string | null;
    createdAt: Date;
  }>;
  issues: {
    equipmentNeedingRepair: Array<{ id: string; name: string; condition: string }>;
    pendingEquipmentRequests: number;
    /** Past bookings nobody resolved (still "confirmed" after they ended). */
    unresolvedBookings: Array<{ bookingId: string; title: string; who: string; endsAt: Date }>;
    total: number;
  };
};

/**
 * Landing data for /admin. Open to anyone holding at least one admin permission; each
 * section is only filled when the viewer holds the permission that governs that data.
 */
export async function getAdminDashboard(db: Executor, viewer: Actor, now: Date = new Date()): Promise<AdminDashboard> {
  assertActiveMember(viewer);
  if (!viewer.isAdmin) throw forbidden();
  const t = sql`${iso(now)}::timestamptz`;
  const who = sql`COALESCE(bd.name, up.display_name, u.name)`;
  const bookingJoins = sql`
    JOIN users u ON u.id = b.requested_by
    LEFT JOIN user_profiles up ON up.user_id = b.requested_by
    LEFT JOIN bands bd ON bd.id = b.band_id`;

  const seeMembers = can(viewer, "members.view") || can(viewer, "members.approve");
  const seeBands = can(viewer, "bands.manage");
  const seeBookings = can(viewer, "bookings.manage");
  const seeAnalytics = can(viewer, "analytics.view");

  const pendingMemberRows = seeMembers
    ? await rows<{ user_id: string; display_name: string; email: string; primary_role: MusicalRole; applied_at: Date; total: number }>(
        db,
        sql`SELECT cm.user_id, up.display_name, u.email, up.primary_role, cm.applied_at, (count(*) OVER ())::int AS total
            FROM club_memberships cm JOIN users u ON u.id = cm.user_id JOIN user_profiles up ON up.user_id = cm.user_id
            WHERE cm.status = 'pending' ORDER BY cm.applied_at LIMIT 5`,
      )
    : [];
  const pendingBandRows = seeBands
    ? await rows<{ id: string; name: string; slug: string; created_at: Date; total: number }>(
        db,
        sql`SELECT id, name, slug, created_at, (count(*) OVER ())::int AS total
            FROM bands WHERE status = 'pending' ORDER BY created_at LIMIT 5`,
      )
    : [];
  const pendingBookingRows = seeBookings
    ? await rows<{ id: string; title: string; who: string; starts_at: Date; total: number }>(
        db,
        sql`SELECT b.id, b.title, ${who} AS who, b.starts_at, (count(*) OVER ())::int AS total
            FROM bookings b ${bookingJoins}
            WHERE b.status = 'pending' AND b.ends_at > ${t} ORDER BY b.starts_at LIMIT 5`,
      )
    : [];
  const upcoming = await rows<{
    id: string;
    title: string;
    type: "individual" | "band";
    who: string;
    starts_at: Date;
    ends_at: Date;
    status: string;
  }>(
    db,
    sql`SELECT b.id, b.title, b.type, ${who} AS who, b.starts_at, b.ends_at, b.status
        FROM bookings b ${bookingJoins}
        WHERE b.status IN ('pending', 'confirmed') AND b.ends_at > ${t} ORDER BY b.starts_at LIMIT 6`,
  );

  const month = await periodFor(db, { kind: "month" }, now);
  // Sequential on purpose: `db` may be a transaction, which owns a single connection.
  const mostActiveMembers = seeAnalytics ? await getMemberLeaderboard(db, viewer, month, 5) : [];
  const mostActiveBands = seeAnalytics ? await getBandLeaderboard(db, viewer, month, 5, now) : [];
  const overview = seeAnalytics ? await getClubOverview(db, viewer, month, now) : null;

  const moderation = can(viewer, "members.moderate") || can(viewer, "members.view")
    ? await rows<{
        id: string;
        type: string;
        reason: string;
        member: string;
        by: string;
        created_at: Date;
        ends_at: Date | null;
        reversed_at: Date | null;
      }>(
        db,
        sql`SELECT ma.id, ma.type, ma.reason, COALESCE(tp.display_name, tu.name) AS member,
                   COALESCE(ap.display_name, au.name) AS by, ma.created_at, ma.ends_at, ma.reversed_at
            FROM moderation_actions ma
            JOIN users tu ON tu.id = ma.user_id LEFT JOIN user_profiles tp ON tp.user_id = ma.user_id
            JOIN users au ON au.id = ma.created_by LEFT JOIN user_profiles ap ON ap.user_id = ma.created_by
            ORDER BY ma.created_at DESC LIMIT 5`,
      )
    : [];
  const activity = can(viewer, "audit.view")
    ? await rows<{ id: number; action: string; entity_type: string; entity_id: string | null; actor: string | null; created_at: Date }>(
        db,
        sql`SELECT al.id::int AS id, al.action, al.entity_type, al.entity_id,
                   COALESCE(up.display_name, u.name) AS actor, al.created_at
            FROM audit_logs al LEFT JOIN users u ON u.id = al.actor_id LEFT JOIN user_profiles up ON up.user_id = al.actor_id
            ORDER BY al.created_at DESC, al.id DESC LIMIT 8`,
      )
    : [];

  const repair = can(viewer, "equipment.manage")
    ? await rows<{ id: string; name: string; condition: string }>(
        db,
        sql`SELECT id, name, condition FROM equipment
            WHERE is_active AND condition IN ('needs_repair', 'out_of_service') ORDER BY updated_at DESC LIMIT 10`,
      )
    : [];
  const [eqReq] = can(viewer, "equipment.manage")
    ? await rows<{ n: number }>(db, sql`SELECT count(*)::int AS n FROM equipment_requests WHERE status = 'pending'`)
    : [{ n: 0 }];
  const unresolved = seeBookings
    ? await rows<{ id: string; title: string; who: string; ends_at: Date }>(
        db,
        sql`SELECT b.id, b.title, ${who} AS who, b.ends_at FROM bookings b ${bookingJoins}
            WHERE b.status = 'confirmed' AND b.ends_at < ${t} ORDER BY b.ends_at DESC LIMIT 10`,
      )
    : [];

  return {
    pendingMembers: {
      count: pendingMemberRows[0]?.total ?? 0,
      items: pendingMemberRows.map((r) => ({
        userId: r.user_id,
        displayName: r.display_name,
        email: r.email,
        primaryRole: r.primary_role,
        appliedAt: new Date(r.applied_at),
      })),
    },
    pendingBands: {
      count: pendingBandRows[0]?.total ?? 0,
      items: pendingBandRows.map((r) => ({ bandId: r.id, name: r.name, slug: r.slug, createdAt: new Date(r.created_at) })),
    },
    pendingBookings: {
      count: pendingBookingRows[0]?.total ?? 0,
      items: pendingBookingRows.map((r) => ({
        bookingId: r.id,
        title: r.title,
        who: r.who,
        startsAt: new Date(r.starts_at),
      })),
    },
    upcomingReservations: upcoming.map((r) => ({
      bookingId: r.id,
      title: r.title,
      type: r.type,
      who: r.who,
      startsAt: new Date(r.starts_at),
      endsAt: new Date(r.ends_at),
      status: r.status,
    })),
    room: await getRoomStatus(db, viewer, now),
    mostActiveMembers,
    mostActiveBands,
    roomUtilization: overview?.roomUtilization ?? 0,
    recentModeration: moderation.map((m) => ({
      id: m.id,
      type: m.type,
      reason: m.reason,
      member: m.member,
      by: m.by,
      createdAt: new Date(m.created_at),
      endsAt: m.ends_at ? new Date(m.ends_at) : null,
      reversed: m.reversed_at !== null,
    })),
    recentActivity: activity.map((a) => ({
      id: a.id,
      action: a.action,
      entityType: a.entity_type,
      entityId: a.entity_id,
      actor: a.actor,
      createdAt: new Date(a.created_at),
    })),
    issues: {
      equipmentNeedingRepair: repair,
      pendingEquipmentRequests: eqReq?.n ?? 0,
      unresolvedBookings: unresolved.map((u) => ({
        bookingId: u.id,
        title: u.title,
        who: u.who,
        endsAt: new Date(u.ends_at),
      })),
      total: repair.length + (eqReq?.n ?? 0) + unresolved.length,
    },
  };
}

/* ───────────────────────── CSV exports (admin) ───────────────────────── */

const istStamp = (d: Date | string | null) =>
  d === null
    ? ""
    : new Intl.DateTimeFormat("en-CA", {
        timeZone: CLUB_TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
        .format(new Date(d))
        .replace(",", "");

export async function exportBookingsCsv(db: Executor, viewer: Actor, period: Period): Promise<string> {
  assertAnalyticsAdmin(viewer);
  const data = await rows<{
    id: string;
    title: string;
    type: string;
    band: string | null;
    requester: string;
    email: string;
    starts_at: Date;
    ends_at: Date;
    minutes: number;
    status: string;
    purpose: string;
    participants: number;
    attended: number;
    cancel_reason: string | null;
  }>(
    db,
    sql`
    SELECT b.id, b.title, b.type, bd.name AS band, COALESCE(up.display_name, u.name) AS requester, u.email,
           b.starts_at, b.ends_at, (${MINUTES})::int AS minutes, b.status, b.purpose,
           (SELECT count(*)::int FROM booking_participants bp WHERE bp.booking_id = b.id) AS participants,
           (SELECT count(*)::int FROM booking_attendance ba WHERE ba.booking_id = b.id) AS attended,
           b.cancel_reason
    FROM bookings b
    JOIN users u ON u.id = b.requested_by
    LEFT JOIN user_profiles up ON up.user_id = b.requested_by
    LEFT JOIN bands bd ON bd.id = b.band_id
    WHERE ${within(sql`b.starts_at`, period)}
    ORDER BY b.starts_at`,
  );
  return toCsv(data, [
    { header: "Booking ID", value: "id" },
    { header: "Title", value: "title" },
    { header: "Type", value: "type" },
    { header: "Band", value: "band" },
    { header: "Requested by", value: "requester" },
    { header: "Email", value: "email" },
    { header: "Starts (IST)", value: (r) => istStamp(r.starts_at) },
    { header: "Ends (IST)", value: (r) => istStamp(r.ends_at) },
    { header: "Duration (min)", value: "minutes" },
    { header: "Status", value: "status" },
    { header: "Purpose", value: "purpose" },
    { header: "Participants", value: "participants" },
    { header: "Attended", value: "attended" },
    { header: "Cancel reason", value: "cancel_reason" },
  ]);
}

export async function exportMembersCsv(db: Executor, viewer: Actor, period: Period): Promise<string> {
  assertAnalyticsAdmin(viewer);
  const data = await rows<{
    name: string;
    display_name: string | null;
    email: string;
    roll_no: string | null;
    entry_year: number | null;
    academic_year: number | null;
    department: string | null;
    primary_role: string | null;
    status: string | null;
    role: string | null;
    joined_at: Date | null;
    bands: string | null;
    sessions: number;
    minutes: number;
    events: number;
    bookings: number;
    no_shows: number;
  }>(
    db,
    sql`
    SELECT COALESCE(up.full_name, u.name) AS name, up.display_name, u.email, up.roll_no, up.entry_year,
           up.academic_year, up.department, up.primary_role::text, cm.status::text, cm.role::text, cm.joined_at,
           (SELECT string_agg(bd.name, '; ' ORDER BY bd.name) FROM band_members bm JOIN bands bd ON bd.id = bm.band_id
              WHERE bm.user_id = u.id AND bm.left_at IS NULL AND bd.status = 'approved') AS bands,
           (SELECT count(*)::int FROM member_activities ma WHERE ma.user_id = u.id AND ma.revoked_at IS NULL
              AND ma.type IN ${SESSION_TYPES} AND ${within(sql`ma.occurred_at`, period)}) AS sessions,
           (SELECT COALESCE(sum(ma.duration_minutes), 0)::float8 FROM member_activities ma WHERE ma.user_id = u.id
              AND ma.revoked_at IS NULL AND ma.type IN ${SESSION_TYPES} AND ${within(sql`ma.occurred_at`, period)}) AS minutes,
           (SELECT count(DISTINCT ma.event_id)::int FROM member_activities ma WHERE ma.user_id = u.id
              AND ma.revoked_at IS NULL AND ma.type IN ${EVENT_TYPES} AND ${within(sql`ma.occurred_at`, period)}) AS events,
           (SELECT count(*)::int FROM bookings b WHERE b.requested_by = u.id AND ${within(sql`b.starts_at`, period)}) AS bookings,
           (SELECT count(*)::int FROM bookings b WHERE b.requested_by = u.id AND b.status = 'no_show'
              AND ${within(sql`b.starts_at`, period)}) AS no_shows
    FROM users u
    JOIN club_memberships cm ON cm.user_id = u.id
    LEFT JOIN user_profiles up ON up.user_id = u.id
    ORDER BY cm.status, name`,
  );
  return toCsv(data, [
    { header: "Name", value: "name" },
    { header: "Display name", value: "display_name" },
    { header: "Email", value: "email" },
    { header: "Roll no", value: "roll_no" },
    { header: "Entry year", value: "entry_year" },
    { header: "Academic year", value: "academic_year" },
    { header: "Department", value: "department" },
    { header: "Primary role", value: "primary_role" },
    { header: "Membership", value: "status" },
    { header: "Club role", value: "role" },
    { header: "Joined (IST)", value: (r) => istStamp(r.joined_at) },
    { header: "Bands", value: "bands" },
    { header: "Sessions attended", value: "sessions" },
    { header: "Practice hours", value: (r) => round1(r.minutes / 60) },
    { header: "Events", value: "events" },
    { header: "Bookings made", value: "bookings" },
    { header: "No-shows", value: "no_shows" },
  ]);
}

export async function exportActivityCsv(db: Executor, viewer: Actor, period: Period): Promise<string> {
  assertAnalyticsAdmin(viewer);
  const data = await rows<{
    occurred_on: string;
    occurred_at: Date;
    member: string;
    email: string;
    type: string;
    minutes: number;
    band: string | null;
    description: string;
    verified_by: string | null;
  }>(
    db,
    sql`
    SELECT ma.occurred_on::text, ma.occurred_at, COALESCE(up.display_name, u.name) AS member, u.email,
           ma.type::text, ma.duration_minutes AS minutes, bd.name AS band, ma.description,
           COALESCE(vp.display_name, vu.name) AS verified_by
    FROM member_activities ma
    JOIN users u ON u.id = ma.user_id
    LEFT JOIN user_profiles up ON up.user_id = ma.user_id
    LEFT JOIN bands bd ON bd.id = ma.band_id
    LEFT JOIN users vu ON vu.id = ma.verified_by
    LEFT JOIN user_profiles vp ON vp.user_id = ma.verified_by
    WHERE ma.revoked_at IS NULL AND ${within(sql`ma.occurred_at`, period)}
    ORDER BY ma.occurred_at, member`,
  );
  return toCsv(data, [
    { header: "Date (IST)", value: "occurred_on" },
    { header: "Time (IST)", value: (r) => istStamp(r.occurred_at).slice(11) },
    { header: "Member", value: "member" },
    { header: "Email", value: "email" },
    { header: "Activity", value: "type" },
    { header: "Minutes", value: "minutes" },
    { header: "Band", value: "band" },
    { header: "Description", value: "description" },
    { header: "Verified by", value: "verified_by" },
  ]);
}

/* ───────────────────────── Semester report (admin) ───────────────────────── */

export type SemesterReport = {
  generatedAt: Date;
  club: { name: string; fullName: string; academicYear: string; semesterName: string };
  period: { from: Date; to: Date; label: string };
  overview: ClubOverview;
  patterns: BookingPatterns;
  trends: MonthlyTrend[];
  topBands: BandStanding[];
  topBookingBand: Awaited<ReturnType<typeof getTopBookingBand>>;
  topMembers: MemberStanding[];
  highlights: MemberHighlights;
  events: Array<{
    eventId: string;
    title: string;
    type: string;
    startsAt: Date;
    venue: string;
    registrations: number;
    attended: number;
  }>;
  membership: { joined: number; pending: number; removed: number };
};

export async function getSemesterReport(db: Executor, viewer: Actor, now: Date = new Date()): Promise<SemesterReport> {
  assertAnalyticsAdmin(viewer);
  const { club } = await getSettings(db);
  const period = await periodFor(db, { kind: "semester" }, now);
  const monthsSpan = Math.min(
    12,
    Math.max(1, Math.ceil(diffDays(club.semesterStart, addDays(club.semesterEnd, 1)) / 30)),
  );
  const overview = await getClubOverview(db, viewer, period, now);
  const patterns = await getBookingPatterns(db, viewer, period);
  const topBands = await getBandLeaderboard(db, viewer, period, 10, now);
  const topBookingBand = await getTopBookingBand(db, viewer, period);
  const topMembers = await getMemberLeaderboard(db, viewer, period, 10);
  const highlights = await getMemberHighlights(db, viewer, period);
  // Trend months are anchored at the semester's end (or today, mid-semester).
  const anchor = new Date(Math.min(now.getTime(), period.to.getTime() - 1));
  const trends = await getMonthlyTrends(db, viewer, monthsSpan, anchor);
  const events = await rows<{
    id: string;
    title: string;
    type: string;
    starts_at: Date;
    venue: string;
    registrations: number;
    attended: number;
  }>(
    db,
    sql`
    SELECT e.id, e.title, e.type::text, e.starts_at, e.venue,
      (SELECT count(*)::int FROM event_registrations er WHERE er.event_id = e.id AND er.status = 'going') AS registrations,
      (SELECT count(DISTINCT ma.user_id)::int FROM member_activities ma
         WHERE ma.event_id = e.id AND ma.revoked_at IS NULL) AS attended
    FROM events e
    WHERE e.status IN ('published', 'completed') AND ${within(sql`e.starts_at`, period)}
    ORDER BY e.starts_at`,
  );
  const [membership] = await rows<{ joined: number; pending: number; removed: number }>(
    db,
    sql`
    SELECT (count(*) FILTER (WHERE cm.joined_at IS NOT NULL AND ${within(sql`cm.joined_at`, period)}))::int AS joined,
           (count(*) FILTER (WHERE cm.status = 'pending'))::int AS pending,
           (count(*) FILTER (WHERE cm.status = 'removed' AND ${within(sql`cm.decided_at`, period)}))::int AS removed
    FROM club_memberships cm`,
  );
  return {
    generatedAt: now,
    club: { name: club.name, fullName: club.fullName, academicYear: club.academicYear, semesterName: club.semesterName },
    period: { from: period.from, to: period.to, label: period.label },
    overview,
    patterns,
    trends,
    topBands,
    topBookingBand,
    topMembers,
    highlights,
    events: events.map((e) => ({
      eventId: e.id,
      title: e.title,
      type: e.type,
      startsAt: new Date(e.starts_at),
      venue: e.venue,
      registrations: e.registrations,
      attended: e.attended,
    })),
    membership: membership ?? { joined: 0, pending: 0, removed: 0 },
  };
}
