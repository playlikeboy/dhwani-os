/**
 * Announcements: club-wide (announcements.manage) and band-scoped (band leaders /
 * co-leaders, or admins with bands.manage). Never hard-deleted — archived instead.
 */
import { and, desc, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import {
  announcementAcknowledgements,
  announcements,
  bandMembers,
  bands,
  clubMemberships,
  userProfiles,
  users,
} from "@/db/schema";
import { createAnnouncementSchema, updateAnnouncementSchema } from "@/lib/validation/community";
import { assertActiveMember, assertCan, can, type Actor } from "../actor";
import { audit } from "../audit";
import { forbidden, invalid, notFound } from "../errors";
import { notify } from "../notify";

type AnnouncementRow = typeof announcements.$inferSelect;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the form.", fields);
}

async function isBandLead(db: Executor, userId: string, bandId: string): Promise<boolean> {
  const [row] = await db
    .select({ role: bandMembers.role })
    .from(bandMembers)
    .where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.userId, userId), isNull(bandMembers.leftAt)));
  return row?.role === "leader" || row?.role === "co_leader";
}

async function isBandMember(db: Executor, userId: string, bandId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: bandMembers.id })
    .from(bandMembers)
    .where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.userId, userId), isNull(bandMembers.leftAt)));
  return Boolean(row);
}

/** Who may publish / edit in a given scope. */
async function assertCanManageScope(db: Executor, actor: Actor, scope: "club" | "band", bandId: string | null) {
  assertActiveMember(actor);
  if (scope === "club") {
    assertCan(actor, "announcements.manage");
    return;
  }
  if (!bandId) throw invalid("Band announcements need a band.");
  if (can(actor, "bands.manage")) return;
  if (!(await isBandLead(db, actor.userId, bandId))) {
    throw forbidden("Only the band's leader or co-leaders can post band announcements.");
  }
}

export async function createAnnouncement(db: DB, actor: Actor, input: unknown, now = new Date()): Promise<{ id: string }> {
  assertActiveMember(actor);
  const data = parse(createAnnouncementSchema, input);
  const bandId = data.scope === "band" ? (data.bandId ?? null) : null;
  const startsAt = data.startsAt ?? now;
  if (startsAt.getTime() > now.getTime() + 90 * 86_400_000) throw invalid("Schedule within the next 90 days.");
  return db.transaction(async (tx) => {
    await assertCanManageScope(tx, actor, data.scope, bandId);
    // Urgent alerts and club-wide email bypass member preferences, so they need the comms permission.
    if (data.scope === "club" && (data.priority === "urgent" || data.sendEmail)) assertCan(actor, "communications.send");
    if (bandId) {
      const [band] = await tx.select({ status: bands.status }).from(bands).where(eq(bands.id, bandId));
      if (!band) throw notFound("Band");
      if (band.status === "archived" || band.status === "rejected") throw forbidden("This band is no longer active.");
    }
    const [row] = await tx
      .insert(announcements)
      .values({
        title: data.title,
        body: data.body,
        scope: data.scope,
        bandId,
        priority: data.priority,
        pinned: data.pinned,
        audience: data.scope === "band" ? "band" : data.audience,
        startsAt,
        expiresAt: data.expiresAt ?? null,
        requiresAck: data.requiresAck,
        sendEmail: data.sendEmail,
        authorId: actor.userId,
      })
      .returning({ id: announcements.id });
    await audit(tx, {
      actorId: actor.userId,
      action: "announcement.create",
      entityType: "announcement",
      entityId: row!.id,
      metadata: {
        scope: data.scope,
        bandId,
        priority: data.priority,
        title: data.title,
        audience: data.audience,
        startsAt: startsAt.toISOString(),
        expiresAt: data.expiresAt?.toISOString() ?? null,
        requiresAck: data.requiresAck,
        sendEmail: data.sendEmail,
      },
    });
    if (startsAt.getTime() <= now.getTime()) await fanOutAnnouncement(tx, row!.id, now);
    return row!;
  });
}

/** Active-member user ids an announcement targets. */
async function announcementRecipients(tx: Executor, a: AnnouncementRow): Promise<string[]> {
  if (a.scope === "band" && a.bandId) {
    const rows = await tx
      .select({ userId: bandMembers.userId })
      .from(bandMembers)
      .innerJoin(clubMemberships, eq(clubMemberships.userId, bandMembers.userId))
      .where(and(eq(bandMembers.bandId, a.bandId), isNull(bandMembers.leftAt), eq(clubMemberships.status, "active")));
    return rows.map((r) => r.userId);
  }
  const rows = await tx
    .select({ userId: clubMemberships.userId })
    .from(clubMemberships)
    .where(
      and(
        eq(clubMemberships.status, "active"),
        a.audience === "core_team" ? inArray(clubMemberships.role, ["super_admin", "admin", "moderator"]) : undefined,
      ),
    );
  return rows.map((r) => r.userId);
}

/**
 * Deliver an announcement's alerts (in-app → push, and email when requested or urgent)
 * exactly once: the row is locked and `delivered_at` is set in the same transaction.
 * Returns false when it was already delivered (or isn't due / is archived / expired).
 */
export async function fanOutAnnouncement(tx: Executor, announcementId: string, now = new Date()): Promise<boolean> {
  const [a] = await tx.select().from(announcements).where(eq(announcements.id, announcementId)).for("update");
  if (!a || a.deliveredAt || a.archivedAt) return false;
  if (a.startsAt.getTime() > now.getTime()) return false;
  if (a.expiresAt && a.expiresAt.getTime() <= now.getTime()) {
    await tx.update(announcements).set({ deliveredAt: now }).where(eq(announcements.id, a.id));
    return false;
  }
  await tx.update(announcements).set({ deliveredAt: now }).where(eq(announcements.id, a.id));
  let band: { name: string; slug: string } | undefined;
  if (a.bandId) [band] = await tx.select({ name: bands.name, slug: bands.slug }).from(bands).where(eq(bands.id, a.bandId));
  const prefix = a.priority === "urgent" ? "Urgent: " : a.priority === "important" ? "Important: " : "";
  const href = band ? `/bands/${band.slug}` : `/announcements#a-${a.id}`;
  const wantsEmail = a.sendEmail || a.priority === "urgent";
  await notify(tx, {
    userIds: await announcementRecipients(tx, a),
    category: "announcement",
    title: band ? `${prefix}${band.name}: ${a.title}` : `${prefix}${a.title}`,
    body: a.body.length > 180 ? `${a.body.slice(0, 177)}…` : a.body,
    href,
    dedupeKey: `announcement:${a.id}`,
    exceptUserId: a.authorId,
    critical: a.priority === "urgent",
    email: wantsEmail
      ? {
          subject: `${prefix}${a.title}`,
          eyebrow: a.priority === "urgent" ? "Urgent announcement" : a.priority === "important" ? "Important announcement" : "Announcement",
          title: a.title,
          body: a.body,
          tone: a.priority === "normal" ? "normal" : a.priority,
          cta: { label: a.requiresAck ? "Read & acknowledge" : "Open in Dhwani OS", href },
          footerNote: band ? `Sent to members of ${band.name}.` : "Sent to Dhwani members.",
        }
      : undefined,
  });
  return true;
}

/** Cron: deliver scheduled announcements whose start time has arrived. */
export async function runAnnouncementFanout(db: DB, now = new Date()) {
  const due = await db
    .select({ id: announcements.id })
    .from(announcements)
    .where(and(isNull(announcements.deliveredAt), isNull(announcements.archivedAt), lte(announcements.startsAt, now)));
  let delivered = 0;
  for (const { id } of due) {
    try {
      if (await db.transaction((tx) => fanOutAnnouncement(tx, id, now))) delivered++;
    } catch (err) {
      console.error("[announcements] fan-out failed", id, err);
    }
  }
  return { delivered };
}

async function loadForManage(tx: Executor, actor: Actor, announcementId: string): Promise<AnnouncementRow> {
  if (!UUID_RE.test(announcementId)) throw notFound("Announcement");
  const [row] = await tx.select().from(announcements).where(eq(announcements.id, announcementId)).for("update");
  if (!row) throw notFound("Announcement");
  await assertCanManageScope(tx, actor, row.scope, row.bandId);
  return row;
}

export async function updateAnnouncement(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertActiveMember(actor);
  const { announcementId, ...patch } = parse(updateAnnouncementSchema, input);
  await db.transaction(async (tx) => {
    const row = await loadForManage(tx, actor, announcementId);
    if (row.archivedAt) throw forbidden("Archived announcements can't be edited.");
    const set: Partial<typeof announcements.$inferInsert> = {};
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.body !== undefined) set.body = patch.body;
    if (patch.priority !== undefined) set.priority = patch.priority;
    if (patch.pinned !== undefined) set.pinned = patch.pinned;
    if (patch.expiresAt !== undefined) set.expiresAt = patch.expiresAt;
    if (patch.requiresAck !== undefined) set.requiresAck = patch.requiresAck;
    if (patch.priority === "urgent" && row.scope === "club") assertCan(actor, "communications.send");
    if (Object.keys(set).length === 0) return;
    await tx.update(announcements).set(set).where(eq(announcements.id, announcementId));
    await audit(tx, {
      actorId: actor.userId,
      action: "announcement.update",
      entityType: "announcement",
      entityId: announcementId,
      metadata: { fields: Object.keys(set) },
    });
  });
}

export async function togglePin(db: DB, actor: Actor, announcementId: string): Promise<{ pinned: boolean }> {
  assertActiveMember(actor);
  return db.transaction(async (tx) => {
    const row = await loadForManage(tx, actor, announcementId);
    const pinned = !row.pinned;
    await tx.update(announcements).set({ pinned }).where(eq(announcements.id, announcementId));
    await audit(tx, {
      actorId: actor.userId,
      action: pinned ? "announcement.pin" : "announcement.unpin",
      entityType: "announcement",
      entityId: announcementId,
    });
    return { pinned };
  });
}

export async function archiveAnnouncement(db: DB, actor: Actor, announcementId: string): Promise<void> {
  assertActiveMember(actor);
  await db.transaction(async (tx) => {
    const row = await loadForManage(tx, actor, announcementId);
    if (row.archivedAt) return;
    await tx.update(announcements).set({ archivedAt: new Date(), pinned: false }).where(eq(announcements.id, announcementId));
    await audit(tx, {
      actorId: actor.userId,
      action: "announcement.archive",
      entityType: "announcement",
      entityId: announcementId,
      metadata: { title: row.title },
    });
  });
}

/* ────────────────────────────── Queries ────────────────────────────── */

const columns = {
  id: announcements.id,
  title: announcements.title,
  body: announcements.body,
  scope: announcements.scope,
  bandId: announcements.bandId,
  bandName: bands.name,
  bandSlug: bands.slug,
  priority: announcements.priority,
  pinned: announcements.pinned,
  audience: announcements.audience,
  startsAt: announcements.startsAt,
  expiresAt: announcements.expiresAt,
  requiresAck: announcements.requiresAck,
  sendEmail: announcements.sendEmail,
  deliveredAt: announcements.deliveredAt,
  authorId: announcements.authorId,
  authorName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
  authorImage: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
  createdAt: announcements.createdAt,
  archivedAt: announcements.archivedAt,
};

function base(db: Executor) {
  return db
    .select(columns)
    .from(announcements)
    .innerJoin(users, eq(users.id, announcements.authorId))
    .leftJoin(userProfiles, eq(userProfiles.userId, announcements.authorId))
    .leftJoin(bands, eq(bands.id, announcements.bandId));
}

const clampLimit = (n: unknown, def: number, max: number) =>
  Math.min(max, Math.max(1, Number.isFinite(Number(n)) ? Math.floor(Number(n)) : def));

/** The viewer's feed: club announcements plus those of bands they currently belong to. Pinned first. */
export async function listAnnouncements(
  db: Executor,
  viewer: Actor,
  opts: { limit?: number; includeExpired?: boolean } = {},
) {
  assertActiveMember(viewer);
  const mine = await db
    .select({ bandId: bandMembers.bandId })
    .from(bandMembers)
    .where(and(eq(bandMembers.userId, viewer.userId), isNull(bandMembers.leftAt)));
  const bandIds = mine.map((m) => m.bandId);
  const now = new Date();
  return base(db)
    .where(
      and(
        isNull(announcements.archivedAt),
        visibleTo(viewer, bandIds),
        lte(announcements.startsAt, now),
        opts.includeExpired ? undefined : or(isNull(announcements.expiresAt), gt(announcements.expiresAt, now)),
      ),
    )
    .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
    .limit(clampLimit(opts.limit, 20, 100));
}

const CORE_ROLES = new Set(["super_admin", "admin", "moderator"]);

/** Club notices for everyone (or core team), plus notices of the viewer's current bands. */
function visibleTo(viewer: Actor, bandIds: string[]) {
  return or(
    and(
      eq(announcements.scope, "club"),
      CORE_ROLES.has(viewer.role) ? undefined : eq(announcements.audience, "all_active"),
    ),
    bandIds.length > 0 ? and(eq(announcements.scope, "band"), inArray(announcements.bandId, bandIds)) : undefined,
  );
}

async function viewerBandIds(db: Executor, viewer: Actor) {
  const mine = await db
    .select({ bandId: bandMembers.bandId })
    .from(bandMembers)
    .where(and(eq(bandMembers.userId, viewer.userId), isNull(bandMembers.leftAt)));
  return mine.map((m) => m.bandId);
}

/** Important / urgent notices that are live right now, with whether the viewer acknowledged. */
export async function listImportantAnnouncements(db: Executor, viewer: Actor) {
  assertActiveMember(viewer);
  const now = new Date();
  const rows = await base(db)
    .where(
      and(
        isNull(announcements.archivedAt),
        inArray(announcements.priority, ["important", "urgent"]),
        visibleTo(viewer, await viewerBandIds(db, viewer)),
        lte(announcements.startsAt, now),
        or(isNull(announcements.expiresAt), gt(announcements.expiresAt, now)),
      ),
    )
    .orderBy(desc(sql`${announcements.priority} = 'urgent'`), desc(announcements.createdAt))
    .limit(10);
  if (rows.length === 0) return [];
  const acks = await db
    .select({ id: announcementAcknowledgements.announcementId })
    .from(announcementAcknowledgements)
    .where(
      and(
        eq(announcementAcknowledgements.userId, viewer.userId),
        inArray(
          announcementAcknowledgements.announcementId,
          rows.map((r) => r.id),
        ),
      ),
    );
  const acked = new Set(acks.map((a) => a.id));
  return rows.map((r) => ({ ...r, acknowledged: acked.has(r.id) }));
}

/** Member acknowledges an announcement ("I've read this"). Idempotent. */
export async function acknowledgeAnnouncement(db: DB, viewer: Actor, announcementId: string) {
  assertActiveMember(viewer);
  if (!UUID_RE.test(announcementId)) throw notFound("Announcement");
  const bandIds = await viewerBandIds(db, viewer);
  const [a] = await db
    .select({ id: announcements.id })
    .from(announcements)
    .where(and(eq(announcements.id, announcementId), isNull(announcements.archivedAt), visibleTo(viewer, bandIds)));
  if (!a) throw notFound("Announcement");
  await db
    .insert(announcementAcknowledgements)
    .values({ announcementId, userId: viewer.userId })
    .onConflictDoNothing();
  return { acknowledged: true };
}

/** Admin: who acknowledged, plus how many targeted members still haven't. */
export async function acknowledgementSummary(db: Executor, actor: Actor, announcementId: string) {
  assertCan(actor, "announcements.manage");
  const [a] = await db.select().from(announcements).where(eq(announcements.id, announcementId));
  if (!a) throw notFound("Announcement");
  const acked = await db
    .select({
      userId: announcementAcknowledgements.userId,
      name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      at: announcementAcknowledgements.acknowledgedAt,
    })
    .from(announcementAcknowledgements)
    .innerJoin(users, eq(users.id, announcementAcknowledgements.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, announcementAcknowledgements.userId))
    .where(eq(announcementAcknowledgements.announcementId, announcementId))
    .orderBy(desc(announcementAcknowledgements.acknowledgedAt));
  const targets = await announcementRecipients(db, a);
  return { acked, targetCount: targets.length };
}

/** Ack counts for many announcements at once (admin list). */
export async function ackCounts(db: Executor, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: announcementAcknowledgements.announcementId, n: sql<number>`count(*)::int` })
    .from(announcementAcknowledgements)
    .where(inArray(announcementAcknowledgements.announcementId, ids))
    .groupBy(announcementAcknowledgements.announcementId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Band announcements are private to the band's current members (and band admins). */
export async function listBandAnnouncements(db: Executor, viewer: Actor, bandId: string, opts: { limit?: number } = {}) {
  assertActiveMember(viewer);
  if (!UUID_RE.test(bandId)) throw notFound("Band");
  if (!can(viewer, "bands.manage") && !(await isBandMember(db, viewer.userId, bandId))) return [];
  return base(db)
    .where(and(eq(announcements.scope, "band"), eq(announcements.bandId, bandId), isNull(announcements.archivedAt)))
    .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
    .limit(clampLimit(opts.limit, 20, 100));
}

/** Everything (including archived) for the admin console. */
export async function listAnnouncementsAdmin(
  db: Executor,
  actor: Actor,
  opts: { includeArchived?: boolean; limit?: number } = {},
) {
  assertCan(actor, "announcements.manage");
  return base(db)
    .where(opts.includeArchived === false ? isNull(announcements.archivedAt) : undefined)
    .orderBy(desc(announcements.createdAt))
    .limit(clampLimit(opts.limit, 100, 500));
}
