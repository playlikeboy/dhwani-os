/**
 * Club directory, member profiles and "Find your bandmates".
 *
 * Privacy rules enforced here (never in the UI):
 *  - Only ACTIVE, non-suspended members are listed; only active members may look.
 *  - Profiles with visibility = 'admins' are hidden from everyone except the owner and
 *    admins holding `members.view`.
 *  - Email, college email and roll number are never returned to ordinary members.
 *  - Upcoming sessions are shown only if the owner allows it (or to the owner / admins).
 * Matching is strictly about musical collaboration: roles, genres and verified activity.
 */
import { and, asc, eq, gt, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "@/db";
import {
  bandMembers,
  bands,
  bookingParticipants,
  bookings,
  clubMemberships,
  eventParticipants,
  eventRegistrations,
  events,
  userProfiles,
  users,
} from "@/db/schema";
import { MUSICAL_ROLES, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { computeStreaks } from "@/lib/contribution";
import { addDays, todayLocal, type LocalDate } from "@/lib/time";
import { assertActiveMember, can, loadActor, type Actor } from "../actor";
import { forbidden, invalid, notFound } from "../errors";
import { getSettings } from "../settings";
import { dailyCounts, getMemberStats, type MemberStats } from "./activity-stats";
import { badgesForUsers, type MemberBadge } from "./badges";

const MINI_WEEKS = 12;
const STREAK_LOOKBACK_DAYS = 400;

const likeEscape = (q: string) => q.replace(/[\\%_]/g, "\\$&");

const notSuspended: SQL = sql`NOT EXISTS (SELECT 1 FROM moderation_actions ma WHERE ma.user_id = ${users.id} AND ma.type = 'suspension' AND ma.reversed_at IS NULL AND ma.starts_at <= now() AND (ma.ends_at IS NULL OR ma.ends_at > now()))`;

async function assertDirectoryAccess(db: DB, viewer: Actor): Promise<{ seeAll: boolean }> {
  assertActiveMember(viewer);
  const seeAll = can(viewer, "members.view");
  if (!seeAll) {
    const settings = await getSettings(db);
    if (!settings.visibility.directoryEnabled) throw forbidden("The member directory is currently switched off.");
  }
  return { seeAll };
}

/** Conditions every publicly listed member must satisfy. */
const listable = (seeAll: boolean) =>
  and(eq(clubMemberships.status, "active"), notSuspended, seeAll ? undefined : eq(userProfiles.visibility, "members"));

export type MemberBand = { id: string; name: string; slug: string; role: "leader" | "co_leader" | "member"; accentColor: string };

async function approvedBandsFor(db: DB, userIds: string[]): Promise<Record<string, MemberBand[]>> {
  const out: Record<string, MemberBand[]> = {};
  if (userIds.length === 0) return out;
  const rows = await db
    .select({
      userId: bandMembers.userId,
      id: bands.id,
      name: bands.name,
      slug: bands.slug,
      role: bandMembers.role,
      accentColor: bands.accentColor,
    })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(inArray(bandMembers.userId, userIds), isNull(bandMembers.leftAt), eq(bands.status, "approved")))
    .orderBy(asc(bands.name));
  for (const { userId, ...band } of rows) (out[userId] ??= []).push(band);
  return out;
}

const cardColumns = {
  userId: users.id,
  displayName: userProfiles.displayName,
  fullName: userProfiles.fullName,
  image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
  academicYear: userProfiles.academicYear,
  entryYear: userProfiles.entryYear,
  department: userProfiles.department,
  primaryRole: userProfiles.primaryRole,
  secondaryRoles: userProfiles.secondaryRoles,
  instruments: userProfiles.instruments,
  genres: userProfiles.genres,
  bio: userProfiles.bio,
  experienceLevel: userProfiles.experienceLevel,
  lookingForBand: userProfiles.lookingForBand,
  clubRole: clubMemberships.role,
};

export const memberSearchSchema = z.object({
  q: z.string().trim().max(60).optional(),
  role: z.enum(MUSICAL_ROLES).optional(),
  instrument: z.string().trim().max(40).optional(),
  genre: z.string().trim().max(40).optional(),
  year: z.coerce.number().int().min(1).max(6).optional(),
  entryYear: z.coerce.number().int().min(1990).max(2100).optional(),
  bandId: z.uuid().optional(),
  lookingForBand: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(24),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export type DirectoryMember = {
  userId: string;
  displayName: string;
  fullName: string;
  image: string | null;
  academicYear: number | null;
  /** Year of joining college — public, rendered as a batch badge (K24). */
  entryYear: number | null;
  department: string | null;
  primaryRole: MusicalRole;
  secondaryRoles: MusicalRole[];
  instruments: string[];
  genres: string[];
  bio: string | null;
  experienceLevel: "beginner" | "intermediate" | "advanced" | "professional";
  lookingForBand: boolean;
  clubRole: "super_admin" | "admin" | "moderator" | "member";
  badges: MemberBadge[];
  bands: MemberBand[];
  /** Sparse day → verified activity count for the last 12 weeks. */
  activity: Record<LocalDate, number>;
  activityCount: number;
  currentStreak: number;
};

async function decorate(
  db: DB,
  rows: Array<Omit<DirectoryMember, "badges" | "bands" | "activity" | "activityCount" | "currentStreak">>,
  now: Date,
): Promise<{ members: DirectoryMember[]; activityFrom: LocalDate; activityTo: LocalDate }> {
  const today = todayLocal(now);
  const activityFrom = addDays(today, -(MINI_WEEKS * 7 - 1));
  const ids = rows.map((r) => r.userId);
  const [bandMap, counts, badgeMap] = await Promise.all([
    approvedBandsFor(db, ids),
    dailyCounts(db, ids, addDays(today, -STREAK_LOOKBACK_DAYS)),
    badgesForUsers(db, ids),
  ]);
  const members = rows.map((r) => {
    const all = counts[r.userId] ?? {};
    const activity: Record<LocalDate, number> = {};
    let activityCount = 0;
    for (const [date, n] of Object.entries(all)) {
      if (date >= activityFrom) {
        activity[date] = n;
        activityCount += n;
      }
    }
    return {
      ...r,
      badges: badgeMap[r.userId] ?? [],
      bands: bandMap[r.userId] ?? [],
      activity,
      activityCount,
      currentStreak: computeStreaks(new Set(Object.keys(all)), today).current,
    };
  });
  return { members, activityFrom, activityTo: today };
}

/** Searchable directory of active club members. */
export async function searchMembers(db: DB, viewer: Actor, input: unknown = {}, now = new Date()) {
  const { seeAll } = await assertDirectoryAccess(db, viewer);
  const parsed = memberSearchSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? "Invalid search.");
  const f = parsed.data;

  const conds: (SQL | undefined)[] = [listable(seeAll)];
  if (f.q) {
    const like = `%${likeEscape(f.q)}%`;
    conds.push(or(ilike(userProfiles.displayName, like), ilike(userProfiles.fullName, like)));
  }
  if (f.role) {
    conds.push(sql`(${userProfiles.primaryRole} = ${f.role} OR ${f.role}::musical_role = ANY(${userProfiles.secondaryRoles}))`);
  }
  if (f.instrument) {
    conds.push(sql`EXISTS (SELECT 1 FROM unnest(${userProfiles.instruments}) i WHERE lower(i) = lower(${f.instrument}))`);
  }
  if (f.genre) {
    conds.push(sql`EXISTS (SELECT 1 FROM unnest(${userProfiles.genres}) g WHERE lower(g) = lower(${f.genre}))`);
  }
  if (f.year) conds.push(eq(userProfiles.academicYear, f.year));
  if (f.entryYear) conds.push(eq(userProfiles.entryYear, f.entryYear));
  if (f.lookingForBand) conds.push(eq(userProfiles.lookingForBand, true));
  if (f.bandId) {
    conds.push(
      sql`EXISTS (SELECT 1 FROM band_members bm JOIN bands bd ON bd.id = bm.band_id WHERE bm.user_id = ${users.id} AND bm.band_id = ${f.bandId} AND bm.left_at IS NULL AND bd.status = 'approved')`,
    );
  }
  const where = and(...conds);

  const rows = await db
    .select(cardColumns)
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(where)
    .orderBy(sql`lower(${userProfiles.displayName})`, asc(users.id))
    .limit(f.limit)
    .offset(f.offset);
  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(where);

  const decorated = await decorate(db, rows, now);
  return { items: decorated.members, total, activityFrom: decorated.activityFrom, activityTo: decorated.activityTo };
}

/** Distinct filter values present among listed members (for directory filter chips). */
export async function getDirectoryFacets(db: DB, viewer: Actor) {
  const { seeAll } = await assertDirectoryAccess(db, viewer);
  const rows = await db
    .select({
      genres: userProfiles.genres,
      instruments: userProfiles.instruments,
      entryYear: userProfiles.entryYear,
    })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(listable(seeAll));
  const genres = new Set<string>();
  const instruments = new Set<string>();
  const entryYears = new Set<number>();
  for (const r of rows) {
    r.genres.forEach((g) => genres.add(g));
    r.instruments.forEach((i) => instruments.add(i));
    if (r.entryYear) entryYears.add(r.entryYear);
  }
  return {
    genres: [...genres].sort(),
    instruments: [...instruments].sort(),
    entryYears: [...entryYears].sort((a, b) => b - a),
  };
}

export type MemberProfile = Omit<DirectoryMember, "activity" | "activityCount" | "currentStreak"> & {
  isSelf: boolean;
  joinedAt: Date | null;
  visibility: "members" | "admins";
  showUpcomingSessions: boolean;
  /** Only present for the owner and for admins with members.view. */
  contact: { email: string; collegeEmail: string | null } | null;
  stats: MemberStats;
  /** null = hidden by the member's privacy setting. */
  upcomingSessions: Array<{
    id: string;
    title: string;
    type: "individual" | "band";
    startsAt: Date;
    endsAt: Date;
    bandName: string | null;
  }> | null;
  events: Array<{
    id: string;
    slug: string;
    title: string;
    type: string;
    startsAt: Date;
    role: "performer" | "organizer" | "volunteer" | "crew" | "attendee";
    attended: boolean;
  }>;
};

/** A member's public-to-members profile. */
export async function getMemberProfile(db: DB, viewer: Actor, userId: string, now = new Date()): Promise<MemberProfile> {
  const isSelf = viewer.userId === userId;
  if (!isSelf) await assertDirectoryAccess(db, viewer);
  else assertActiveMember(viewer);
  const isAdmin = can(viewer, "members.view");

  const [row] = await db
    .select({
      ...cardColumns,
      email: users.email,
      collegeEmail: userProfiles.collegeEmail,
      visibility: userProfiles.visibility,
      showUpcomingSessions: userProfiles.showUpcomingSessions,
      joinedAt: clubMemberships.joinedAt,
    })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(eq(users.id, userId));
  if (!row) throw notFound("Member");

  if (!isSelf && !isAdmin) {
    // Same 404 for hidden, pending, suspended and removed people: existence is not leaked.
    const target = await loadActor(db, userId, now);
    if (!target || target.state !== "active" || row.visibility !== "members") throw notFound("Member");
  }

  const canSeeSessions = isSelf || isAdmin || row.showUpcomingSessions;
  const [bandMap, badgeMap, stats, sessions, participations, registrations] = await Promise.all([
    approvedBandsFor(db, [userId]),
    badgesForUsers(db, [userId]),
    getMemberStats(db, userId, now),
    canSeeSessions
      ? db
          .select({
            id: bookings.id,
            title: bookings.title,
            type: bookings.type,
            startsAt: bookings.startsAt,
            endsAt: bookings.endsAt,
            bandName: bands.name,
          })
          .from(bookings)
          .leftJoin(bands, eq(bands.id, bookings.bandId))
          .where(
            and(
              eq(bookings.status, "confirmed"),
              gt(bookings.endsAt, now),
              or(
                eq(bookings.requestedBy, userId),
                sql`EXISTS (SELECT 1 FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id} AND bp.user_id = ${userId})`,
              ),
            ),
          )
          .orderBy(asc(bookings.startsAt))
          .limit(8)
      : Promise.resolve(null),
    db
      .select({
        id: events.id,
        slug: events.slug,
        title: events.title,
        type: events.type,
        startsAt: events.startsAt,
        role: eventParticipants.role,
        attended: eventParticipants.attended,
      })
      .from(eventParticipants)
      .innerJoin(events, eq(events.id, eventParticipants.eventId))
      .where(and(eq(eventParticipants.userId, userId), inArray(events.status, ["published", "completed"]))),
    db
      .select({
        id: events.id,
        slug: events.slug,
        title: events.title,
        type: events.type,
        startsAt: events.startsAt,
      })
      .from(eventRegistrations)
      .innerJoin(events, eq(events.id, eventRegistrations.eventId))
      .where(
        and(
          eq(eventRegistrations.userId, userId),
          eq(eventRegistrations.status, "going"),
          inArray(events.status, ["published", "completed"]),
        ),
      ),
  ]);

  const eventList: MemberProfile["events"] = participations.map((p) => ({ ...p }));
  const seen = new Set(eventList.map((e) => e.id));
  for (const r of registrations) {
    if (!seen.has(r.id)) eventList.push({ ...r, role: "attendee", attended: false });
  }
  eventList.sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());

  const { email, collegeEmail, visibility, showUpcomingSessions, joinedAt, ...card } = row;
  return {
    ...card,
    isSelf,
    joinedAt,
    visibility,
    showUpcomingSessions,
    contact: isSelf || isAdmin ? { email, collegeEmail } : null,
    badges: badgeMap[userId] ?? [],
    bands: bandMap[userId] ?? [],
    stats,
    upcomingSessions: sessions,
    events: eventList.slice(0, 20),
  };
}

export const bandmateSearchSchema = z.object({
  roles: z.array(z.enum(MUSICAL_ROLES)).min(1, "Pick at least one role you're looking for.").max(6),
  genres: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export type BandmateMatch = DirectoryMember & {
  score: number;
  /** Human-readable, purely musical reasons for the match. */
  reasons: string[];
  matchedRoles: MusicalRole[];
  sharedGenres: string[];
};

const SCORE = { primary: 50, secondary: 25, genre: 8, genreCap: 3, looking: 15, active: 10 } as const;

/**
 * "I need a drummer and a bassist for a rock band" → ranked members.
 * Score: primary role match (strong) > secondary role match > shared genres > open to joining a band
 * > verified activity in the last 30 days. Only musical attributes are considered.
 */
export async function findBandmates(db: DB, viewer: Actor, input: unknown, now = new Date()) {
  await assertDirectoryAccess(db, viewer);
  const parsed = bandmateSearchSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? "Invalid search.");
  const { roles, limit } = parsed.data;

  let genres = parsed.data.genres;
  if (!genres || genres.length === 0) {
    const [mine] = await db
      .select({ genres: userProfiles.genres })
      .from(userProfiles)
      .where(eq(userProfiles.userId, viewer.userId));
    genres = mine?.genres ?? [];
  }
  const wanted = new Map(genres.map((g) => [g.toLowerCase(), g]));
  const roleArray = sql`ARRAY[${sql.join(
    roles.map((r) => sql`${r}`),
    sql`, `,
  )}]::musical_role[]`;

  // Candidate search always respects profile visibility — even for admins — because this is a
  // member-facing discovery feature, not an administrative view.
  const rows = await db
    .select(cardColumns)
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(
      and(
        listable(false),
        ne(users.id, viewer.userId),
        sql`(${userProfiles.primaryRole} = ANY(${roleArray}) OR ${userProfiles.secondaryRoles} && ${roleArray})`,
      ),
    )
    .limit(500);

  const decorated = await decorate(db, rows, now);
  const recentFrom = addDays(todayLocal(now), -30);

  const matches: BandmateMatch[] = decorated.members.map((m) => {
    const reasons: string[] = [];
    const matchedRoles: MusicalRole[] = [];
    let score = 0;
    if (roles.includes(m.primaryRole)) {
      score += SCORE.primary;
      matchedRoles.push(m.primaryRole);
      reasons.push(`${ROLE_LABELS[m.primaryRole]} (primary role)`);
    }
    const secondary = m.secondaryRoles.filter((r) => roles.includes(r) && r !== m.primaryRole);
    if (secondary.length > 0) {
      score += SCORE.secondary;
      matchedRoles.push(...secondary);
      reasons.push(`Also plays as ${secondary.map((r) => ROLE_LABELS[r].toLowerCase()).join(", ")}`);
    }
    const sharedGenres = m.genres.filter((g) => wanted.has(g.toLowerCase()));
    if (sharedGenres.length > 0) {
      score += Math.min(sharedGenres.length, SCORE.genreCap) * SCORE.genre;
      reasons.push(`Into ${sharedGenres.slice(0, 3).join(", ")}`);
    }
    if (m.lookingForBand) {
      score += SCORE.looking;
      reasons.push("Looking for a band");
    }
    const recent = Object.entries(m.activity).reduce((n, [date, c]) => (date >= recentFrom ? n + c : n), 0);
    if (recent > 0) {
      score += SCORE.active + Math.min(recent, 5);
      reasons.push("Active this month");
    }
    return { ...m, score, reasons, matchedRoles, sharedGenres };
  });

  matches.sort((a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName));
  return {
    items: matches.slice(0, limit),
    total: matches.length,
    searchedGenres: genres,
    activityFrom: decorated.activityFrom,
    activityTo: decorated.activityTo,
  };
}
