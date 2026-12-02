/**
 * Member administration: approvals, moderation, removal, roles and permissions.
 *
 * Three deliberately separate sanctions:
 *  - room ban      → moderation_actions(type=room_ban): member stays fully active, only booking is blocked
 *  - suspension    → moderation_actions(type=suspension): member loses all access until it ends / is lifted
 *  - removal       → club_memberships.status=removed (+ a removal action for the record): out of the club
 *
 * Every function authorizes against the freshly loaded Actor and writes an audit row.
 */
import { and, desc, eq, gt, ilike, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { DB, Tx } from "@/db";
import {
  auditLogs,
  bandInvitations,
  bandJoinRequests,
  bandMembers,
  bandMembershipHistory,
  bands,
  bookingAttendance,
  bookingEvents,
  bookingParticipants,
  bookings,
  clubMemberships,
  memberPermissions,
  moderationActions,
  permissions,
  rolePermissions,
  sessions,
  userProfiles,
  users,
} from "@/db/schema";
import { ALL_PERMISSIONS, PERMISSIONS, ROLE_LABEL, ROLE_RANK, type ClubRole, type Permission } from "@/lib/permissions";
import { formatDay } from "@/lib/time";
import {
  auditListSchema,
  memberListSchema,
  memberPermissionSchema,
  optionalReasonSchema,
  reasonSchema,
  restrictionSchema,
  rolePermissionSchema,
  roleSchema,
} from "@/lib/validation/moderation";
import { assertCan, loadActor, outranks, type Actor, type MemberState } from "../actor";
import { audit } from "../audit";
import { conflict, forbidden, invalid, notFound } from "../errors";
import { notify } from "../notify";
import { badgesForUsers, type MemberBadge } from "./badges";

/* ───────────────────────────── helpers ───────────────────────────── */

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid(r.error.issues[0]?.message ?? "Invalid input.");
  return r.data;
}

const likeEscape = (q: string) => q.replace(/[\\%_]/g, "\\$&");

type Target = {
  userId: string;
  name: string;
  email: string;
  status: "pending" | "active" | "rejected" | "removed";
  role: ClubRole;
};

/** Load + row-lock the target's membership so concurrent admin actions serialize. */
async function lockTarget(tx: Tx, userId: string): Promise<Target> {
  const [m] = await tx.select().from(clubMemberships).where(eq(clubMemberships.userId, userId)).for("update");
  if (!m) throw notFound("Member");
  const [u] = await tx
    .select({ name: users.name, email: users.email, displayName: userProfiles.displayName })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, userId));
  if (!u) throw notFound("Member");
  return { userId, name: u.displayName ?? u.name, email: u.email, status: m.status, role: m.role };
}

/** Nobody acts on themselves, and nobody acts on an equal or higher rank (super admins excepted). */
function assertCanActOn(actor: Actor, target: Target): void {
  if (actor.userId === target.userId) throw forbidden("You can't perform this action on yourself.");
  if (!outranks(actor, target.role)) {
    throw forbidden(`You can't act on ${ROLE_LABEL[target.role].toLowerCase()}s — that needs a higher role.`);
  }
}

/** The club must always keep at least one active super admin. */
async function assertNotLastSuperAdmin(tx: Tx, target: Target): Promise<void> {
  if (target.role !== "super_admin" || target.status !== "active") return;
  const [{ n } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(clubMemberships)
    .where(
      and(
        eq(clubMemberships.role, "super_admin"),
        eq(clubMemberships.status, "active"),
        ne(clubMemberships.userId, target.userId),
      ),
    );
  if (n === 0) throw conflict("This is the last super admin. Promote another super admin first.");
}

const activeRestrictionWhere = (now: Date) =>
  and(
    isNull(moderationActions.reversedAt),
    lte(moderationActions.startsAt, now),
    or(isNull(moderationActions.endsAt), gt(moderationActions.endsAt, now)),
  );

/** SQL: target user currently has an un-reversed, in-window action of `type`. */
const hasActive = (type: "suspension" | "room_ban"): SQL =>
  sql`EXISTS (SELECT 1 FROM moderation_actions ma WHERE ma.user_id = ${users.id} AND ma.type = ${type} AND ma.reversed_at IS NULL AND ma.starts_at <= now() AND (ma.ends_at IS NULL OR ma.ends_at > now()))`;

function resolveEnd(input: { days?: number; endsAt?: Date }, now: Date): Date | null {
  if (input.days) return new Date(now.getTime() + input.days * 86_400_000);
  if (input.endsAt) {
    if (input.endsAt <= now) throw invalid("The end date must be in the future.");
    return input.endsAt;
  }
  return null;
}

const untilText = (endsAt: Date | null) => (endsAt ? `until ${formatDay(endsAt)}` : "until further notice");

/**
 * Cancel the member's own upcoming reservations (they can no longer use the room in that window)
 * and tell the other participants. Bookings are never deleted.
 */
async function cancelFutureBookings(
  tx: Tx,
  opts: { userId: string; actorId: string; reason: string; now: Date; until?: Date | null },
): Promise<number> {
  const rows = await tx
    .select({ id: bookings.id, title: bookings.title, status: bookings.status })
    .from(bookings)
    .where(
      and(
        eq(bookings.requestedBy, opts.userId),
        inArray(bookings.status, ["pending", "confirmed"]),
        gt(bookings.startsAt, opts.now),
        opts.until ? lte(bookings.startsAt, opts.until) : undefined,
      ),
    )
    .for("update");
  for (const b of rows) {
    await tx
      .update(bookings)
      .set({ status: "cancelled", cancelledBy: opts.actorId, cancelledAt: opts.now, cancelReason: opts.reason })
      .where(eq(bookings.id, b.id));
    await tx.insert(bookingEvents).values({
      bookingId: b.id,
      actorId: opts.actorId,
      action: "cancelled",
      fromStatus: b.status,
      toStatus: "cancelled",
      reason: opts.reason,
    });
    const others = await tx
      .select({ userId: bookingParticipants.userId })
      .from(bookingParticipants)
      .where(eq(bookingParticipants.bookingId, b.id));
    await notify(tx, {
      userIds: others.map((o) => o.userId),
      exceptUserId: opts.userId,
      category: "booking",
      title: "Session cancelled",
      body: `"${b.title}" was cancelled by the club admins.`,
      href: `/bookings/${b.id}`,
      dedupeKey: `booking-cancelled:${b.id}`,
    });
  }
  return rows.length;
}

/* ───────────────────────────── queries ───────────────────────────── */

export type AdminMemberRow = {
  userId: string;
  name: string;
  displayName: string | null;
  email: string;
  image: string | null;
  academicYear: number | null;
  /** Admin-only: never returned by the member directory. */
  rollNo: string | null;
  entryYear: number | null;
  department: string | null;
  primaryRole: string | null;
  registeredAt: Date;
  appliedAt: Date | null;
  joinedAt: Date | null;
  role: ClubRole;
  state: MemberState;
  suspension: { id: string; reason: string; endsAt: Date | null } | null;
  roomBan: { id: string; reason: string; endsAt: Date | null } | null;
  bookingsTotal: number;
  bookingsAttended: number;
  activeBands: number;
  activity30d: number;
  badges: MemberBadge[];
};

export async function listMembersAdmin(
  db: DB,
  actor: Actor,
  input: unknown = {},
): Promise<{ items: AdminMemberRow[]; total: number; counts: Record<string, number> }> {
  assertCan(actor, "members.view");
  const f = parse(memberListSchema, input);
  const now = new Date();

  const conds: (SQL | undefined)[] = [];
  switch (f.status) {
    case "pending":
    case "rejected":
    case "removed":
      conds.push(eq(clubMemberships.status, f.status));
      break;
    case "active":
      conds.push(eq(clubMemberships.status, "active"), sql`NOT ${hasActive("suspension")}`);
      break;
    case "suspended":
      conds.push(eq(clubMemberships.status, "active"), hasActive("suspension"));
      break;
    case "room_banned":
      conds.push(eq(clubMemberships.status, "active"), hasActive("room_ban"));
      break;
    case "admins":
      conds.push(ne(clubMemberships.role, "member"), eq(clubMemberships.status, "active"));
      break;
  }
  if (f.q) {
    const like = `%${likeEscape(f.q)}%`;
    conds.push(
      or(
        ilike(users.name, like),
        ilike(users.email, like),
        ilike(userProfiles.displayName, like),
        ilike(userProfiles.rollNo, like),
      ),
    );
  }
  const where = and(...conds);

  const base = () =>
    db
      .select({
        userId: users.id,
        name: users.name,
        displayName: userProfiles.displayName,
        email: users.email,
        image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
        academicYear: userProfiles.academicYear,
        rollNo: userProfiles.rollNo,
        entryYear: userProfiles.entryYear,
        department: userProfiles.department,
        primaryRole: userProfiles.primaryRole,
        hasProfile: sql<boolean>`${userProfiles.userId} IS NOT NULL`,
        registeredAt: users.createdAt,
        appliedAt: clubMemberships.appliedAt,
        joinedAt: clubMemberships.joinedAt,
        status: clubMemberships.status,
        role: clubMemberships.role,
        bookingsTotal: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.requested_by = ${users.id})`,
        bookingsAttended: sql<number>`(SELECT count(*)::int FROM booking_attendance ba WHERE ba.user_id = ${users.id})`,
        activeBands: sql<number>`(SELECT count(*)::int FROM band_members bm JOIN bands bd ON bd.id = bm.band_id WHERE bm.user_id = ${users.id} AND bm.left_at IS NULL AND bd.status = 'approved')`,
        activity30d: sql<number>`(SELECT count(*)::int FROM member_activities act WHERE act.user_id = ${users.id} AND act.revoked_at IS NULL AND act.occurred_at > now() - interval '30 days')`,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id));

  const rows = await base()
    .where(where)
    .orderBy(sql`${clubMemberships.appliedAt} DESC NULLS LAST`, desc(users.createdAt))
    .limit(f.limit)
    .offset(f.offset);

  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(where);

  const ids = rows.map((r) => r.userId);
  const [restrictions, badgeMap] = await Promise.all([
    ids.length
      ? db
          .select({
            id: moderationActions.id,
            userId: moderationActions.userId,
            type: moderationActions.type,
            reason: moderationActions.reason,
            endsAt: moderationActions.endsAt,
          })
          .from(moderationActions)
          .where(
            and(
              inArray(moderationActions.userId, ids),
              inArray(moderationActions.type, ["suspension", "room_ban"]),
              activeRestrictionWhere(now),
            ),
          )
      : Promise.resolve([]),
    badgesForUsers(db, ids),
  ]);
  const pick = (userId: string, type: "suspension" | "room_ban") => {
    const r = restrictions.filter((x) => x.userId === userId && x.type === type);
    if (r.length === 0) return null;
    r.sort((a, b) => (a.endsAt === null ? -1 : b.endsAt === null ? 1 : b.endsAt.getTime() - a.endsAt.getTime()));
    const top = r[0]!;
    return { id: top.id, reason: top.reason, endsAt: top.endsAt };
  };

  const items: AdminMemberRow[] = rows.map((r) => {
    const suspension = pick(r.userId, "suspension");
    let state: MemberState;
    if (!r.hasProfile || r.status === null) state = "onboarding";
    else if (r.status === "active") state = suspension ? "suspended" : "active";
    else state = r.status;
    return {
      userId: r.userId,
      name: r.name,
      displayName: r.displayName,
      email: r.email,
      image: r.image,
      academicYear: r.academicYear,
      rollNo: r.rollNo,
      entryYear: r.entryYear,
      department: r.department,
      primaryRole: r.primaryRole,
      registeredAt: r.registeredAt,
      appliedAt: r.appliedAt,
      joinedAt: r.joinedAt,
      role: r.role ?? "member",
      state,
      suspension,
      roomBan: pick(r.userId, "room_ban"),
      bookingsTotal: r.bookingsTotal,
      bookingsAttended: r.bookingsAttended,
      activeBands: r.activeBands,
      activity30d: r.activity30d,
      badges: badgeMap[r.userId] ?? [],
    };
  });

  const [c] = await db
    .select({
      all: sql<number>`count(*)::int`,
      pending: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'pending')::int`,
      active: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'active' AND NOT ${hasActive("suspension")})::int`,
      suspended: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'active' AND ${hasActive("suspension")})::int`,
      room_banned: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'active' AND ${hasActive("room_ban")})::int`,
      rejected: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'rejected')::int`,
      removed: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'removed')::int`,
      admins: sql<number>`count(*) FILTER (WHERE ${clubMemberships.status} = 'active' AND ${clubMemberships.role} <> 'member')::int`,
    })
    .from(users)
    .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id));

  return { items, total, counts: { ...(c ?? {}) } };
}

export async function getMemberAdmin(db: DB, actor: Actor, userId: string) {
  assertCan(actor, "members.view");
  const [row] = await db
    .select({ user: users, profile: userProfiles, membership: clubMemberships })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(eq(users.id, userId));
  if (!row) throw notFound("Member");
  const target = await loadActor(db, userId);
  if (!target) throw notFound("Member");

  const admin = alias(users, "admin_user");
  const reverser = alias(users, "reverser_user");

  const [bandRows, badgeMap, moderation, overrides, recentBookings, auditRows, stats] = await Promise.all([
    db
      .select({
        bandId: bands.id,
        name: bands.name,
        slug: bands.slug,
        status: bands.status,
        role: bandMembers.role,
        instrument: bandMembers.instrument,
        joinedAt: bandMembers.joinedAt,
        leftAt: bandMembers.leftAt,
      })
      .from(bandMembers)
      .innerJoin(bands, eq(bands.id, bandMembers.bandId))
      .where(eq(bandMembers.userId, userId))
      .orderBy(desc(bandMembers.joinedAt)),
    badgesForUsers(db, [userId]),
    db
      .select({
        id: moderationActions.id,
        type: moderationActions.type,
        reason: moderationActions.reason,
        startsAt: moderationActions.startsAt,
        endsAt: moderationActions.endsAt,
        createdAt: moderationActions.createdAt,
        createdById: moderationActions.createdBy,
        createdByName: admin.name,
        reversedAt: moderationActions.reversedAt,
        reversedByName: reverser.name,
        reversalReason: moderationActions.reversalReason,
      })
      .from(moderationActions)
      .innerJoin(admin, eq(admin.id, moderationActions.createdBy))
      .leftJoin(reverser, eq(reverser.id, moderationActions.reversedBy))
      .where(eq(moderationActions.userId, userId))
      .orderBy(desc(moderationActions.createdAt)),
    db
      .select({
        permission: memberPermissions.permissionKey,
        granted: memberPermissions.granted,
        grantedByName: admin.name,
        createdAt: memberPermissions.createdAt,
      })
      .from(memberPermissions)
      .leftJoin(admin, eq(admin.id, memberPermissions.grantedBy))
      .where(eq(memberPermissions.userId, userId)),
    db
      .select({
        id: bookings.id,
        title: bookings.title,
        type: bookings.type,
        status: bookings.status,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        attended: sql<boolean>`EXISTS (SELECT 1 FROM ${bookingAttendance} ba WHERE ba.booking_id = ${bookings.id} AND ba.user_id = ${userId})`,
      })
      .from(bookings)
      .where(
        or(
          eq(bookings.requestedBy, userId),
          sql`EXISTS (SELECT 1 FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id} AND bp.user_id = ${userId})`,
        ),
      )
      .orderBy(desc(bookings.startsAt))
      .limit(15),
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorId: auditLogs.actorId,
        actorName: admin.name,
      })
      .from(auditLogs)
      .leftJoin(admin, eq(admin.id, auditLogs.actorId))
      .where(or(and(eq(auditLogs.entityType, "user"), eq(auditLogs.entityId, userId)), eq(auditLogs.actorId, userId)))
      .orderBy(desc(auditLogs.id))
      .limit(25),
    db
      .select({
        bookingsTotal: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.requested_by = ${userId})`,
        bookingsCancelled: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.requested_by = ${userId} AND b.status = 'cancelled')`,
        noShows: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.requested_by = ${userId} AND b.status = 'no_show')`,
        attended: sql<number>`(SELECT count(*)::int FROM booking_attendance ba WHERE ba.user_id = ${userId})`,
        practiceMinutes: sql<number>`(SELECT coalesce(sum(duration_minutes), 0)::int FROM member_activities a WHERE a.user_id = ${userId} AND a.revoked_at IS NULL AND a.type IN ('individual_session', 'band_rehearsal'))`,
        activity30d: sql<number>`(SELECT count(*)::int FROM member_activities a WHERE a.user_id = ${userId} AND a.revoked_at IS NULL AND a.occurred_at > now() - interval '30 days')`,
      })
      .from(sql`(SELECT 1) AS one`),
  ]);

  return {
    userId,
    name: row.user.name,
    email: row.user.email,
    emailVerified: row.user.emailVerified,
    image: row.profile?.avatarUrl ?? row.user.image,
    registeredAt: row.user.createdAt,
    profile: row.profile,
    membership: row.membership,
    role: target.role,
    state: target.state,
    suspension: target.suspension,
    roomBan: target.roomBan,
    effectivePermissions: [...target.permissions],
    /** What the viewing admin is allowed to do to this person (UI hints; services re-check). */
    viewerCanActOn: actor.userId !== userId && outranks(actor, target.role),
    badges: badgeMap[userId] ?? [],
    bands: bandRows,
    moderation,
    permissionOverrides: overrides,
    recentBookings,
    audit: auditRows,
    stats: stats[0] ?? {
      bookingsTotal: 0,
      bookingsCancelled: 0,
      noShows: 0,
      attended: 0,
      practiceMinutes: 0,
      activity30d: 0,
    },
  };
}

/** Everyone holding an elevated role (active memberships only). */
export async function listAdmins(db: DB, actor: Actor) {
  assertCan(actor, "members.view");
  return db
    .select({
      userId: users.id,
      name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      email: users.email,
      image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
      role: clubMemberships.role,
      joinedAt: clubMemberships.joinedAt,
    })
    .from(clubMemberships)
    .innerJoin(users, eq(users.id, clubMemberships.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(and(ne(clubMemberships.role, "member"), eq(clubMemberships.status, "active")))
    .orderBy(
      sql`CASE ${clubMemberships.role} WHEN 'super_admin' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END`,
      users.name,
    );
}

export async function listModerationActions(
  db: DB,
  actor: Actor,
  input: { activeOnly?: boolean; type?: "suspension" | "room_ban" | "removal" | "warning"; limit?: number } = {},
) {
  assertCan(actor, "members.view");
  const now = new Date();
  const target = alias(users, "target_user");
  const admin = alias(users, "admin_user");
  const reverser = alias(users, "reverser_user");
  const rows = await db
    .select({
      id: moderationActions.id,
      type: moderationActions.type,
      reason: moderationActions.reason,
      startsAt: moderationActions.startsAt,
      endsAt: moderationActions.endsAt,
      createdAt: moderationActions.createdAt,
      userId: moderationActions.userId,
      userName: target.name,
      userImage: target.image,
      createdById: moderationActions.createdBy,
      createdByName: admin.name,
      reversedAt: moderationActions.reversedAt,
      reversedByName: reverser.name,
      reversalReason: moderationActions.reversalReason,
    })
    .from(moderationActions)
    .innerJoin(target, eq(target.id, moderationActions.userId))
    .innerJoin(admin, eq(admin.id, moderationActions.createdBy))
    .leftJoin(reverser, eq(reverser.id, moderationActions.reversedBy))
    .where(
      and(
        input.type ? eq(moderationActions.type, input.type) : undefined,
        input.activeOnly
          ? and(activeRestrictionWhere(now), inArray(moderationActions.type, ["suspension", "room_ban"]))
          : undefined,
      ),
    )
    .orderBy(desc(moderationActions.createdAt))
    .limit(Math.min(input.limit ?? 100, 300));
  return rows.map((r) => ({
    ...r,
    active: r.reversedAt === null && r.startsAt <= now && (r.endsAt === null || r.endsAt > now) && r.type !== "warning",
  }));
}

export async function listAuditLogs(db: DB, actor: Actor, input: unknown = {}) {
  assertCan(actor, "audit.view");
  const f = parse(auditListSchema, input);
  const like = f.q ? `%${likeEscape(f.q)}%` : null;
  const where = and(
    f.entityType ? eq(auditLogs.entityType, f.entityType) : undefined,
    f.entityId ? eq(auditLogs.entityId, f.entityId) : undefined,
    f.actorId ? eq(auditLogs.actorId, f.actorId) : undefined,
    like ? or(ilike(auditLogs.action, like), ilike(users.name, like), ilike(auditLogs.entityId, like)) : undefined,
  );
  const items = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      metadata: auditLogs.metadata,
      createdAt: auditLogs.createdAt,
      actorId: auditLogs.actorId,
      actorName: users.name,
      actorImage: users.image,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(where)
    .orderBy(desc(auditLogs.id))
    .limit(f.limit)
    .offset(f.offset);
  const [{ total } = { total: 0 }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(where);
  const entityTypes = await db.selectDistinct({ entityType: auditLogs.entityType }).from(auditLogs);
  return { items, total, entityTypes: entityTypes.map((e) => e.entityType).sort() };
}

/* ─────────────────────────── membership decisions ─────────────────────────── */

export async function approveMember(db: DB, actor: Actor, userId: string) {
  assertCan(actor, "members.approve");
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "pending" && target.status !== "rejected") {
      throw conflict(target.status === "active" ? "This member is already approved." : "Removed members must be reinstated instead.");
    }
    const now = new Date();
    await tx
      .update(clubMemberships)
      .set({ status: "active", decidedAt: now, decidedBy: actor.userId, decisionReason: null, joinedAt: now })
      .where(eq(clubMemberships.userId, userId));
    await audit(tx, {
      actorId: actor.userId,
      action: "membership.approved",
      entityType: "user",
      entityId: userId,
      metadata: { from: target.status },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: "You're in! Welcome to Dhwani 🎶",
      body: "Your membership was approved. Book the room, find a band, make some noise.",
      href: "/dashboard",
      dedupeKey: `membership-approved:${userId}:${now.getTime()}`,
      critical: true,
      email: { eyebrow: "Membership approved", cta: { label: "Open Dhwani OS", href: "/dashboard" } },
    });
    return { status: "active" as const };
  });
}

export async function rejectMember(db: DB, actor: Actor, userId: string, input: unknown) {
  assertCan(actor, "members.approve");
  const { reason } = parse(reasonSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "pending") throw conflict("Only pending applications can be rejected.");
    await tx
      .update(clubMemberships)
      .set({ status: "rejected", decidedAt: new Date(), decidedBy: actor.userId, decisionReason: reason })
      .where(eq(clubMemberships.userId, userId));
    await audit(tx, {
      actorId: actor.userId,
      action: "membership.rejected",
      entityType: "user",
      entityId: userId,
      metadata: { reason },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: "Membership application not approved",
      body: reason,
      href: "/pending-approval",
      dedupeKey: `membership-rejected:${userId}:${Date.now()}`,
      critical: true,
      email: { eyebrow: "Membership", tone: "important", cta: { label: "View status", href: "/pending-approval" } },
    });
    return { status: "rejected" as const };
  });
}

/* ───────────────────────────── moderation ───────────────────────────── */

async function restrict(
  db: DB,
  actor: Actor,
  userId: string,
  input: unknown,
  type: "suspension" | "room_ban",
): Promise<{ actionId: string; endsAt: Date | null; cancelledBookings: number }> {
  assertCan(actor, "members.moderate");
  const data = parse(restrictionSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "active") throw conflict("Only active members can be restricted.");
    if (type === "suspension") await assertNotLastSuperAdmin(tx, target);
    const now = new Date();
    const [existing] = await tx
      .select({ id: moderationActions.id })
      .from(moderationActions)
      .where(and(eq(moderationActions.userId, userId), eq(moderationActions.type, type), activeRestrictionWhere(now)));
    if (existing) {
      throw conflict(
        type === "suspension"
          ? "This member is already suspended. Lift the current suspension first."
          : "This member's room access is already revoked. Restore it first.",
      );
    }
    const endsAt = resolveEnd(data, now);
    const [action] = await tx
      .insert(moderationActions)
      .values({ userId, type, reason: data.reason, startsAt: now, endsAt, createdBy: actor.userId })
      .returning({ id: moderationActions.id });
    const cancelledBookings = await cancelFutureBookings(tx, {
      userId,
      actorId: actor.userId,
      now,
      until: endsAt,
      reason: type === "suspension" ? "Requester's membership was suspended" : "Requester's room access was revoked",
    });
    await audit(tx, {
      actorId: actor.userId,
      action: type === "suspension" ? "member.suspended" : "member.room_access_revoked",
      entityType: "user",
      entityId: userId,
      metadata: { actionId: action!.id, reason: data.reason, endsAt: endsAt?.toISOString() ?? null, cancelledBookings },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: type === "suspension" ? "Your membership is suspended" : "Your music room access is revoked",
      body: `${untilText(endsAt)[0]!.toUpperCase()}${untilText(endsAt).slice(1)}. Reason: ${data.reason}`,
      href: type === "suspension" ? "/pending-approval" : "/bookings",
      dedupeKey: `moderation:${action!.id}`,
      critical: true,
      email: { eyebrow: type === "suspension" ? "Membership suspended" : "Room access revoked", tone: "urgent" },
    });
    return { actionId: action!.id, endsAt, cancelledBookings };
  });
}

/** Temporarily (or indefinitely) suspend club membership. Effective on the member's next request. */
export const suspendMember = (db: DB, actor: Actor, userId: string, input: unknown) =>
  restrict(db, actor, userId, input, "suspension");

/** Block room booking only — the member keeps bands, events and everything else. */
export const revokeRoomAccess = (db: DB, actor: Actor, userId: string, input: unknown) =>
  restrict(db, actor, userId, input, "room_ban");

export async function warnMember(db: DB, actor: Actor, userId: string, input: unknown) {
  assertCan(actor, "members.moderate");
  const { reason } = parse(reasonSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "active") throw conflict("Only active members can be warned.");
    const [action] = await tx
      .insert(moderationActions)
      .values({ userId, type: "warning", reason, createdBy: actor.userId })
      .returning({ id: moderationActions.id });
    await audit(tx, {
      actorId: actor.userId,
      action: "member.warned",
      entityType: "user",
      entityId: userId,
      metadata: { actionId: action!.id, reason },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: "A note from the club admins",
      body: reason,
      href: "/notifications",
    });
    return { actionId: action!.id };
  });
}

async function reverseInTx(tx: Tx, actor: Actor, actionId: string, reason: string) {
  const [action] = await tx.select().from(moderationActions).where(eq(moderationActions.id, actionId)).for("update");
  if (!action) throw notFound("Moderation action");
  if (action.type === "removal") throw conflict("Removals are undone by reinstating the member.");
  if (action.reversedAt) throw conflict("This action has already been reversed.");
  const target = await lockTarget(tx, action.userId);
  assertCanActOn(actor, target);
  const now = new Date();
  await tx
    .update(moderationActions)
    .set({ reversedAt: now, reversedBy: actor.userId, reversalReason: reason || null })
    .where(eq(moderationActions.id, actionId));
  const wasActive = action.startsAt <= now && (action.endsAt === null || action.endsAt > now);
  await audit(tx, {
    actorId: actor.userId,
    action:
      action.type === "suspension"
        ? "member.suspension_lifted"
        : action.type === "room_ban"
          ? "member.room_access_restored"
          : "member.warning_withdrawn",
    entityType: "user",
    entityId: action.userId,
    metadata: { actionId, reason: reason || null },
  });
  if (wasActive && action.type !== "warning") {
    await notify(tx, {
      userIds: [action.userId],
      category: "membership",
      title: action.type === "suspension" ? "Your suspension was lifted" : "Your music room access is restored",
      body: action.type === "suspension" ? "Welcome back." : "You can book the room again.",
      href: action.type === "suspension" ? "/dashboard" : "/bookings/new",
    });
  }
  return { userId: action.userId, type: action.type };
}

/** Reverse a suspension, room ban or warning (kept in history, marked reversed). */
export async function reverseModerationAction(db: DB, actor: Actor, actionId: string, input: unknown = {}) {
  assertCan(actor, "members.moderate");
  const { reason } = parse(optionalReasonSchema, input);
  return db.transaction((tx) => reverseInTx(tx, actor, actionId, reason));
}

async function reverseAllActive(db: DB, actor: Actor, userId: string, type: "suspension" | "room_ban", input: unknown) {
  assertCan(actor, "members.moderate");
  const { reason } = parse(optionalReasonSchema, input);
  return db.transaction(async (tx) => {
    const now = new Date();
    const active = await tx
      .select({ id: moderationActions.id })
      .from(moderationActions)
      .where(and(eq(moderationActions.userId, userId), eq(moderationActions.type, type), activeRestrictionWhere(now)));
    if (active.length === 0) {
      throw conflict(type === "suspension" ? "This member is not suspended." : "This member's room access is not revoked.");
    }
    for (const a of active) await reverseInTx(tx, actor, a.id, reason);
    return { reversed: active.length };
  });
}

export const liftSuspension = (db: DB, actor: Actor, userId: string, input: unknown = {}) =>
  reverseAllActive(db, actor, userId, "suspension", input);

export const restoreRoomAccess = (db: DB, actor: Actor, userId: string, input: unknown = {}) =>
  reverseAllActive(db, actor, userId, "room_ban", input);

/* ───────────────────────────── removal ───────────────────────────── */

/**
 * End every active band membership of a departing member without ever leaving a band leaderless:
 * a sole leader hands over to the longest-standing co-leader (else longest-standing member);
 * a band with nobody left is archived. History rows are kept for all of it.
 */
async function leaveAllBands(tx: Tx, userId: string, actorId: string, now: Date) {
  const mine = await tx
    .select({ id: bandMembers.id, bandId: bandMembers.bandId, role: bandMembers.role, bandName: bands.name, slug: bands.slug })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(eq(bandMembers.userId, userId), isNull(bandMembers.leftAt)));

  for (const m of mine) {
    const others = await tx
      .select({ id: bandMembers.id, userId: bandMembers.userId, role: bandMembers.role, joinedAt: bandMembers.joinedAt })
      .from(bandMembers)
      .where(and(eq(bandMembers.bandId, m.bandId), isNull(bandMembers.leftAt), ne(bandMembers.userId, userId)))
      .orderBy(bandMembers.joinedAt)
      .for("update");

    if (m.role === "leader" && others.length > 0 && !others.some((o) => o.role === "leader")) {
      const heir = others.find((o) => o.role === "co_leader") ?? others[0]!;
      await tx.update(bandMembers).set({ role: "leader" }).where(eq(bandMembers.id, heir.id));
      await tx.insert(bandMembershipHistory).values({
        bandId: m.bandId,
        userId: heir.userId,
        action: "leadership_transferred",
        actorId,
        note: "Previous leader was removed from the club",
      });
      await notify(tx, {
        userIds: [heir.userId],
        category: "band",
        title: `You now lead ${m.bandName}`,
        body: "The previous leader left the club, so leadership passed to you.",
        href: `/bands/${m.slug}`,
      });
      await notify(tx, {
        userIds: others.map((o) => o.userId),
        exceptUserId: heir.userId,
        category: "band",
        title: `${m.bandName} has a new leader`,
        href: `/bands/${m.slug}`,
      });
    }

    if (others.length === 0) {
      await tx
        .update(bands)
        .set({ status: "archived", archivedAt: now, decisionReason: "Last member was removed from the club" })
        .where(and(eq(bands.id, m.bandId), ne(bands.status, "archived")));
    }

    await tx.update(bandMembers).set({ leftAt: now }).where(eq(bandMembers.id, m.id));
    await tx.insert(bandMembershipHistory).values({
      bandId: m.bandId,
      userId,
      action: "removed",
      actorId,
      note: "Removed from the club",
    });
  }

  await tx
    .update(bandJoinRequests)
    .set({ status: "withdrawn", decidedAt: now })
    .where(and(eq(bandJoinRequests.userId, userId), eq(bandJoinRequests.status, "pending")));
  await tx
    .update(bandInvitations)
    .set({ status: "expired", respondedAt: now })
    .where(and(eq(bandInvitations.inviteeId, userId), eq(bandInvitations.status, "pending")));
  return mine.length;
}

/** Permanently remove someone from the club. Distinct from suspension and from a room ban. */
export async function removeMember(db: DB, actor: Actor, userId: string, input: unknown) {
  assertCan(actor, "members.remove");
  const { reason } = parse(reasonSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status === "removed") throw conflict("This member has already been removed.");
    if (target.status !== "active") throw conflict("Only approved members can be removed. Reject the application instead.");
    await assertNotLastSuperAdmin(tx, target);
    const now = new Date();

    await tx
      .update(clubMemberships)
      // Elevated roles never survive a removal: a reinstated member starts again as a plain member.
      .set({ status: "removed", role: "member", decidedAt: now, decidedBy: actor.userId, decisionReason: reason })
      .where(eq(clubMemberships.userId, userId));
    await tx.delete(memberPermissions).where(eq(memberPermissions.userId, userId));
    const [action] = await tx
      .insert(moderationActions)
      .values({ userId, type: "removal", reason, startsAt: now, createdBy: actor.userId })
      .returning({ id: moderationActions.id });

    const cancelledBookings = await cancelFutureBookings(tx, {
      userId,
      actorId: actor.userId,
      now,
      reason: "Requester was removed from the club",
    });
    // Drop them from other people's upcoming sessions (past participation stays as history).
    await tx.execute(sql`
      DELETE FROM booking_participants bp USING bookings b
      WHERE bp.booking_id = b.id AND bp.user_id = ${userId} AND b.starts_at > ${now} AND b.requested_by <> ${userId}
    `);
    const bandsLeft = await leaveAllBands(tx, userId, actor.userId, now);
    // Sign them out everywhere.
    await tx.delete(sessions).where(eq(sessions.userId, userId));

    await audit(tx, {
      actorId: actor.userId,
      action: "member.removed",
      entityType: "user",
      entityId: userId,
      metadata: { actionId: action!.id, reason, previousRole: target.role, cancelledBookings, bandsLeft },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: "You have been removed from the club",
      body: reason,
      href: "/pending-approval",
      dedupeKey: `moderation:${action!.id}`,
      critical: true,
      email: { eyebrow: "Membership", tone: "urgent", cta: undefined },
    });
    return { actionId: action!.id, cancelledBookings, bandsLeft };
  });
}

export async function reinstateMember(db: DB, actor: Actor, userId: string, input: unknown = {}) {
  assertCan(actor, "members.remove");
  const { reason } = parse(optionalReasonSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "removed") throw conflict("Only removed members can be reinstated.");
    const now = new Date();
    await tx
      .update(clubMemberships)
      .set({ status: "active", role: "member", decidedAt: now, decidedBy: actor.userId, decisionReason: reason || null })
      .where(eq(clubMemberships.userId, userId));
    await tx
      .update(moderationActions)
      .set({ reversedAt: now, reversedBy: actor.userId, reversalReason: reason || "Reinstated" })
      .where(
        and(eq(moderationActions.userId, userId), eq(moderationActions.type, "removal"), isNull(moderationActions.reversedAt)),
      );
    await audit(tx, {
      actorId: actor.userId,
      action: "member.reinstated",
      entityType: "user",
      entityId: userId,
      metadata: { reason: reason || null },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: "Welcome back to Dhwani",
      body: "Your membership has been reinstated.",
      href: "/dashboard",
      dedupeKey: `membership-reinstated:${userId}:${Date.now()}`,
      critical: true,
      email: { eyebrow: "Membership reinstated" },
    });
    return { status: "active" as const };
  });
}

/* ─────────────────────── roles & fine-grained permissions ─────────────────────── */

const ELEVATED: ClubRole[] = ["admin", "super_admin"];

export async function setMemberRole(db: DB, actor: Actor, userId: string, input: unknown) {
  assertCan(actor, "roles.manage");
  const { role } = parse(roleSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    if (actor.userId === userId) throw forbidden("You can't change your own role.");
    if (target.status !== "active") throw conflict("Only active members can hold a role.");
    if (target.role === role) throw conflict(`This member is already ${ROLE_LABEL[role]}.`);
    if (!outranks(actor, target.role)) throw forbidden("You can't change the role of someone at or above your level.");
    // Granting or revoking admin-level roles is reserved for super admins.
    if ((ELEVATED.includes(role) || ELEVATED.includes(target.role)) && actor.role !== "super_admin") {
      throw forbidden("Only a super admin can assign or revoke admin roles.");
    }
    if (actor.role !== "super_admin" && ROLE_RANK[role] >= ROLE_RANK[actor.role]) {
      throw forbidden("You can't grant a role equal to or above your own.");
    }
    if (target.role === "super_admin") await assertNotLastSuperAdmin(tx, target);

    await tx.update(clubMemberships).set({ role }).where(eq(clubMemberships.userId, userId));
    // Overrides were granted in the context of the old role — start clean when demoted to member.
    if (role === "member") await tx.delete(memberPermissions).where(eq(memberPermissions.userId, userId));
    await audit(tx, {
      actorId: actor.userId,
      action: "member.role_changed",
      entityType: "user",
      entityId: userId,
      metadata: { from: target.role, to: role },
    });
    await notify(tx, {
      userIds: [userId],
      category: "membership",
      title: `Your club role is now ${ROLE_LABEL[role]}`,
      body:
        ROLE_RANK[role] > ROLE_RANK[target.role]
          ? "You have new responsibilities in Dhwani OS."
          : "Your administrative access has changed.",
      href: ROLE_RANK[role] > 0 ? "/admin" : "/dashboard",
      dedupeKey: `role-changed:${userId}:${role}:${Date.now()}`,
      // Access changes are security-relevant: always delivered, always emailed.
      critical: true,
      email: { eyebrow: "Account access changed", tone: "important" },
    });
    return { from: target.role, to: role };
  });
}

/** Per-member override on top of the role: grant an extra permission, revoke one, or go back to the role default. */
export async function setMemberPermission(db: DB, actor: Actor, userId: string, input: unknown) {
  assertCan(actor, "roles.manage");
  const { permission, mode } = parse(memberPermissionSchema, input);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    assertCanActOn(actor, target);
    if (target.status !== "active") throw conflict("Only active members can hold permissions.");
    if (target.role === "super_admin") throw conflict("Super admins always hold every permission.");
    if (mode === "grant" && !actor.permissions.has(permission)) {
      throw forbidden("You can't grant a permission you don't hold yourself.");
    }
    if (mode === "inherit") {
      await tx
        .delete(memberPermissions)
        .where(and(eq(memberPermissions.userId, userId), eq(memberPermissions.permissionKey, permission)));
    } else {
      const granted = mode === "grant";
      await tx
        .insert(memberPermissions)
        .values({ userId, permissionKey: permission, granted, grantedBy: actor.userId })
        .onConflictDoUpdate({
          target: [memberPermissions.userId, memberPermissions.permissionKey],
          set: { granted, grantedBy: actor.userId, createdAt: new Date() },
        });
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "member.permission_changed",
      entityType: "user",
      entityId: userId,
      metadata: { permission, mode },
    });
    return { permission, mode };
  });
}

export async function getRolePermissionMatrix(db: DB, actor: Actor) {
  assertCan(actor, "roles.manage");
  const rows = await db.select().from(rolePermissions);
  const catalogue = await db.select().from(permissions);
  const described = new Map(catalogue.map((c) => [c.key, c.description]));
  const roles: Record<ClubRole, Permission[]> = { super_admin: [...ALL_PERMISSIONS], admin: [], moderator: [], member: [] };
  for (const r of rows) {
    if (r.role === "super_admin") continue;
    if ((ALL_PERMISSIONS as string[]).includes(r.permissionKey)) roles[r.role].push(r.permissionKey as Permission);
  }
  return {
    permissions: ALL_PERMISSIONS.map((key) => ({ key, description: described.get(key) ?? PERMISSIONS[key] })),
    roles,
    editable: actor.role === "super_admin",
  };
}

/** Edit what a role grants. Super admins only; the super admin role itself is not editable. */
export async function setRolePermission(db: DB, actor: Actor, input: unknown) {
  assertCan(actor, "roles.manage");
  if (actor.role !== "super_admin") throw forbidden("Only a super admin can change what a role grants.");
  const { role, permission, enabled } = parse(rolePermissionSchema, input);
  if (role === "super_admin") throw conflict("Super admins always hold every permission.");
  return db.transaction(async (tx) => {
    if (enabled) {
      await tx.insert(rolePermissions).values({ role, permissionKey: permission }).onConflictDoNothing();
    } else {
      await tx
        .delete(rolePermissions)
        .where(and(eq(rolePermissions.role, role), eq(rolePermissions.permissionKey, permission)));
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "role.permission_changed",
      entityType: "role",
      entityId: role,
      metadata: { permission, enabled },
    });
    return { role, permission, enabled };
  });
}
