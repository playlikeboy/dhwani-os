/**
 * Announcements: club-wide (announcements.manage) and band-scoped (band leaders /
 * co-leaders, or admins with bands.manage). Never hard-deleted — archived instead.
 */
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import { announcements, bandMembers, bands, clubMemberships, userProfiles, users } from "@/db/schema";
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

export async function createAnnouncement(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertActiveMember(actor);
  const data = parse(createAnnouncementSchema, input);
  const bandId = data.scope === "band" ? (data.bandId ?? null) : null;
  return db.transaction(async (tx) => {
    await assertCanManageScope(tx, actor, data.scope, bandId);
    let band: { name: string; slug: string; status: string } | undefined;
    if (bandId) {
      [band] = await tx.select({ name: bands.name, slug: bands.slug, status: bands.status }).from(bands).where(eq(bands.id, bandId));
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
        authorId: actor.userId,
      })
      .returning({ id: announcements.id });
    await audit(tx, {
      actorId: actor.userId,
      action: "announcement.create",
      entityType: "announcement",
      entityId: row!.id,
      metadata: { scope: data.scope, bandId, priority: data.priority, title: data.title },
    });

    const recipients = bandId
      ? await tx
          .select({ userId: bandMembers.userId })
          .from(bandMembers)
          .innerJoin(clubMemberships, eq(clubMemberships.userId, bandMembers.userId))
          .where(and(eq(bandMembers.bandId, bandId), isNull(bandMembers.leftAt), eq(clubMemberships.status, "active")))
      : await tx.select({ userId: clubMemberships.userId }).from(clubMemberships).where(eq(clubMemberships.status, "active"));
    const prefix = data.priority === "important" ? "Important: " : "";
    await notify(tx, {
      userIds: recipients.map((r) => r.userId),
      category: "announcement",
      title: band ? `${prefix}${band.name}: ${data.title}` : `${prefix}${data.title}`,
      body: data.body.length > 180 ? `${data.body.slice(0, 177)}…` : data.body,
      href: band ? `/bands/${band.slug}` : "/dashboard#announcements",
      dedupeKey: `announcement:${row!.id}`,
      exceptUserId: actor.userId,
    });
    return row!;
  });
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
export async function listAnnouncements(db: Executor, viewer: Actor, opts: { limit?: number } = {}) {
  assertActiveMember(viewer);
  const mine = await db
    .select({ bandId: bandMembers.bandId })
    .from(bandMembers)
    .where(and(eq(bandMembers.userId, viewer.userId), isNull(bandMembers.leftAt)));
  const bandIds = mine.map((m) => m.bandId);
  return base(db)
    .where(
      and(
        isNull(announcements.archivedAt),
        or(
          eq(announcements.scope, "club"),
          bandIds.length > 0 ? and(eq(announcements.scope, "band"), inArray(announcements.bandId, bandIds)) : undefined,
        ),
      ),
    )
    .orderBy(desc(announcements.pinned), desc(announcements.createdAt))
    .limit(clampLimit(opts.limit, 20, 100));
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
