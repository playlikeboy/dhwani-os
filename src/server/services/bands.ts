/**
 * Bands: creation, approval, membership, invitations, join requests, leadership.
 *
 * Invariants enforced here (and backed by the database):
 * - A member is in a band at most once at a time (partial unique index).
 * - At most one pending join request / invitation per (band, member) (partial unique indexes).
 * - A band with members always has a leader (checked in code + deferred constraint trigger).
 * - Leaving never deletes anything: memberships get `left_at`, history rows are appended,
 *   bookings stay untouched.
 */
import { and, asc, desc, eq, gte, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { DB, Tx } from "@/db";
import {
  bandActivities,
  bandInvitations,
  bandJoinRequests,
  bandMembers,
  bandMembershipHistory,
  bandOpenPositions,
  bands,
  bookings,
  clubMemberships,
  userProfiles,
  users,
} from "@/db/schema";
import type { MusicalRole } from "@/lib/constants";
import {
  createBandSchema,
  discoverBandsSchema,
  inviteSchema,
  joinRequestSchema,
  openPositionsSchema,
  reasonSchema,
  updateBandSchema,
  type BandStatus,
} from "@/lib/validation/band";
import { assertActiveMember, assertCan, can, loadActor, type Actor } from "../actor";
import { audit } from "../audit";
import { AppError, conflict, forbidden, invalid, notFound, pgCode, pgConstraint } from "../errors";
import { notify, usersWithPermission } from "../notify";
import { getSettings } from "../settings";

type BandRow = typeof bands.$inferSelect;
type BandMemberRole = "leader" | "co_leader" | "member";
type HistoryAction = "founded" | "joined" | "left" | "removed" | "role_changed" | "leadership_transferred";
export type ViewerRelation = "member" | "requested" | "invited" | null;

/* ───────────────────────────── helpers ───────────────────────────── */

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the highlighted fields.", fields);
}

/** Translate database-level guarantees into friendly conflicts. */
function translate(err: unknown): never {
  if (err instanceof AppError) throw err;
  const code = pgCode(err);
  if (code === "23505") {
    switch (pgConstraint(err)) {
      case "bands_name_ci_idx":
        throw conflict("A band with that name already exists.");
      case "bands_slug_unique":
        throw conflict("That band name is too close to an existing one. Try a different name.");
      case "band_members_active_unique":
        throw conflict("That person is already a member of this band.");
      case "band_join_requests_pending_unique":
        throw conflict("There is already a pending request to join this band.");
      case "band_invitations_pending_unique":
        throw conflict("That person already has a pending invitation to this band.");
      case "band_open_positions_unique":
        throw conflict("Each role can only be listed once.");
    }
  }
  if (code === "23514" && /without a leader/.test(String((err as { message?: unknown })?.message ?? causeMessage(err)))) {
    throw conflict("A band must always have a leader. Transfer leadership first.");
  }
  throw err;
}

function causeMessage(err: unknown): string {
  let e: unknown = err;
  const parts: string[] = [];
  for (let i = 0; i < 4 && e && typeof e === "object"; i++) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string") parts.push(m);
    e = (e as { cause?: unknown }).cause;
  }
  return parts.join(" | ");
}

/** Run a mutation in a transaction; constraint failures (incl. deferred, at commit) become AppErrors. */
async function mutate<T>(db: DB, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(fn);
  } catch (err) {
    if (pgCode(err) === "23514" && /without a leader/.test(causeMessage(err))) {
      throw conflict("A band must always have a leader. Transfer leadership first.");
    }
    translate(err);
  }
}

export function slugify(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || "band";
}

/** Slugs that would collide with static routes under /bands. */
const RESERVED_SLUGS = new Set(["create", "new", "edit", "admin", "discover", "invitations", "requests"]);

async function uniqueSlug(tx: Tx, name: string): Promise<string> {
  let base = slugify(name);
  if (RESERVED_SLUGS.has(base)) base = `${base}-band`;
  const taken = await tx
    .select({ slug: bands.slug })
    .from(bands)
    .where(or(eq(bands.slug, base), ilike(bands.slug, `${base}-%`)));
  const set = new Set(taken.map((t) => t.slug));
  if (!set.has(base)) return base;
  for (let i = 2; i < 500; i++) if (!set.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now().toString(36)}`;
}

/** Lock the band row so concurrent membership changes are serialised. */
async function lockBand(tx: Tx, bandId: string): Promise<BandRow> {
  if (!/^[0-9a-f-]{36}$/i.test(bandId)) throw notFound("Band");
  const [band] = await tx.select().from(bands).where(eq(bands.id, bandId)).for("update");
  if (!band) throw notFound("Band");
  return band;
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

async function activeMembership(tx: Tx | DB, bandId: string, userId: string) {
  const [m] = await tx
    .select()
    .from(bandMembers)
    .where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.userId, userId), isNull(bandMembers.leftAt)));
  return m ?? null;
}

async function activeMembers(tx: Tx | DB, bandId: string) {
  return tx
    .select()
    .from(bandMembers)
    .where(and(eq(bandMembers.bandId, bandId), isNull(bandMembers.leftAt)));
}

async function managerIds(tx: Tx | DB, bandId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: bandMembers.userId })
    .from(bandMembers)
    .where(
      and(
        eq(bandMembers.bandId, bandId),
        isNull(bandMembers.leftAt),
        inArray(bandMembers.role, ["leader", "co_leader"]),
      ),
    );
  return rows.map((r) => r.userId);
}

/** Bands that count against a member's band limit: anything still alive. */
const LIVE_STATUSES: BandStatus[] = ["pending", "approved", "suspended"];

async function countUserBands(tx: Tx | DB, userId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(eq(bandMembers.userId, userId), isNull(bandMembers.leftAt), inArray(bands.status, LIVE_STATUSES)));
  return row?.n ?? 0;
}

async function displayName(tx: Tx | DB, userId: string): Promise<string> {
  const [row] = await tx
    .select({ displayName: userProfiles.displayName, name: users.name })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, userId));
  return row?.displayName ?? row?.name ?? "A member";
}

async function history(
  tx: Tx,
  entry: { bandId: string; userId: string; action: HistoryAction; actorId: string | null; note?: string | null },
) {
  await tx.insert(bandMembershipHistory).values({
    bandId: entry.bandId,
    userId: entry.userId,
    action: entry.action,
    actorId: entry.actorId,
    note: entry.note ?? null,
  });
}

/** Leader / co-leader of the band, or an admin with bands.manage. Returns the actor's band role (null for admins). */
async function assertManager(
  tx: Tx | DB,
  actor: Actor,
  bandId: string,
  opts: { leaderOnly?: boolean; allowAdmin?: boolean } = {},
): Promise<BandMemberRole | null> {
  assertActiveMember(actor);
  const m = await activeMembership(tx, bandId, actor.userId);
  if (m && (m.role === "leader" || (!opts.leaderOnly && m.role === "co_leader"))) return m.role;
  if (opts.allowAdmin && can(actor, "bands.manage")) return null;
  throw forbidden(
    opts.leaderOnly ? "Only the band leader can do that." : "Only the band's leaders can do that.",
  );
}

/**
 * Add a member. Verifies the target is still an active club member and that neither the
 * band nor the member is over its limit, then resolves any other pending request/invite.
 */
async function joinBand(
  tx: Tx,
  band: BandRow,
  userId: string,
  opts: {
    role?: BandMemberRole;
    instrument?: MusicalRole | null;
    actorId: string | null;
    action?: HistoryAction;
    note?: string;
    /** Admins may exceed the per-member band limit deliberately. */
    skipUserLimit?: boolean;
  },
) {
  const target = await loadActor(tx, userId);
  if (!target || target.state !== "active") throw conflict("That person is not an active club member.");
  if (await activeMembership(tx, band.id, userId)) throw conflict("That person is already a member of this band.");

  const settings = await getSettings(tx);
  const members = await activeMembers(tx, band.id);
  if (members.length >= settings.bands.maxMembersPerBand) {
    throw conflict(`This band is full (${settings.bands.maxMembersPerBand} members max).`);
  }
  if (!opts.skipUserLimit && (await countUserBands(tx, userId)) >= settings.bands.maxBandsPerMember) {
    throw conflict(`A member can be in at most ${settings.bands.maxBandsPerMember} bands.`);
  }

  await tx.insert(bandMembers).values({
    bandId: band.id,
    userId,
    role: opts.role ?? "member",
    instrument: opts.instrument ?? null,
  });
  await history(tx, {
    bandId: band.id,
    userId,
    action: opts.action ?? "joined",
    actorId: opts.actorId,
    note: opts.note,
  });
  const now = new Date();
  await tx
    .update(bandJoinRequests)
    .set({ status: "accepted", decidedAt: now, decidedBy: opts.actorId })
    .where(
      and(eq(bandJoinRequests.bandId, band.id), eq(bandJoinRequests.userId, userId), eq(bandJoinRequests.status, "pending")),
    );
  await tx
    .update(bandInvitations)
    .set({ status: "accepted", respondedAt: now })
    .where(
      and(eq(bandInvitations.bandId, band.id), eq(bandInvitations.inviteeId, userId), eq(bandInvitations.status, "pending")),
    );
}

/** End every active membership and expire pending requests/invitations (used by archive/reject). */
async function endAllMemberships(tx: Tx, band: BandRow, actorId: string | null, note: string) {
  const members = await activeMembers(tx, band.id);
  const now = new Date();
  if (members.length > 0) {
    await tx
      .update(bandMembers)
      .set({ leftAt: now })
      .where(and(eq(bandMembers.bandId, band.id), isNull(bandMembers.leftAt)));
    await tx.insert(bandMembershipHistory).values(
      members.map((m) => ({ bandId: band.id, userId: m.userId, action: "left", actorId, note })),
    );
  }
  await tx
    .update(bandJoinRequests)
    .set({ status: "expired", decidedAt: now })
    .where(and(eq(bandJoinRequests.bandId, band.id), eq(bandJoinRequests.status, "pending")));
  await tx
    .update(bandInvitations)
    .set({ status: "expired", respondedAt: now })
    .where(and(eq(bandInvitations.bandId, band.id), eq(bandInvitations.status, "pending")));
  return members.map((m) => m.userId);
}

const bandHref = (band: { slug: string }) => `/bands/${band.slug}`;

/* ───────────────────────────── creation ───────────────────────────── */

export async function createBand(db: DB, actor: Actor, input: unknown): Promise<{ id: string; slug: string; status: BandStatus }> {
  assertActiveMember(actor);
  const data = parse(createBandSchema, input);
  const founderIds = [...new Set([actor.userId, ...data.founderIds])];
  const leaderId = data.leaderId ?? actor.userId;
  if (!founderIds.includes(leaderId)) throw invalid("The band leader must be one of the founding members.", { leaderId: "Pick a founding member" });

  return mutate(db, async (tx) => {
    const settings = await getSettings(tx);
    if (founderIds.length > settings.bands.maxMembersPerBand) {
      throw invalid(`A band can have at most ${settings.bands.maxMembersPerBand} members.`);
    }
    const [dupe] = await tx
      .select({ id: bands.id })
      .from(bands)
      .where(sql`lower(${bands.name}) = lower(${data.name})`);
    if (dupe) throw conflict("A band with that name already exists.");

    for (const id of founderIds) {
      const founder = id === actor.userId ? actor : await loadActor(tx, id);
      if (!founder || founder.state !== "active") {
        throw invalid("Every founding member must be an active club member.", { founderIds: "Remove inactive members" });
      }
      if ((await countUserBands(tx, id)) >= settings.bands.maxBandsPerMember) {
        throw conflict(
          id === actor.userId
            ? `You can be in at most ${settings.bands.maxBandsPerMember} bands.`
            : `${founder.displayName} is already in the maximum number of bands.`,
        );
      }
    }

    const status: BandStatus = settings.bands.requireApproval ? "pending" : "approved";
    const now = new Date();
    const [band] = await tx
      .insert(bands)
      .values({
        name: data.name,
        slug: await uniqueSlug(tx, data.name),
        tagline: data.tagline,
        description: data.description,
        primaryGenre: data.primaryGenre,
        secondaryGenres: [...new Set(data.secondaryGenres)].filter((g) => g !== data.primaryGenre),
        logoUrl: data.logoUrl,
        ...(data.accentColor ? { accentColor: data.accentColor } : {}),
        status,
        createdBy: actor.userId,
        decidedAt: status === "approved" ? now : null,
        decisionReason: status === "approved" ? "Auto-approved (approval not required)" : null,
      })
      .returning();
    if (!band) throw new Error("band insert returned nothing");

    await tx.insert(bandMembers).values(
      founderIds.map((userId) => ({
        bandId: band.id,
        userId,
        role: (userId === leaderId ? "leader" : "member") as BandMemberRole,
      })),
    );
    await tx.insert(bandMembershipHistory).values(
      founderIds.map((userId) => ({
        bandId: band.id,
        userId,
        action: "founded",
        actorId: actor.userId,
        note: userId === leaderId ? "Founding leader" : null,
      })),
    );
    if (data.openPositions.length > 0) {
      await tx.insert(bandOpenPositions).values(data.openPositions.map((p) => ({ bandId: band.id, role: p.role, note: p.note })));
    }

    await audit(tx, {
      actorId: actor.userId,
      action: "band.create",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, status, founders: founderIds, leaderId },
    });
    await notify(tx, {
      userIds: founderIds,
      exceptUserId: actor.userId,
      category: "band",
      title: `You're a founding member of ${band.name}`,
      body: `${actor.displayName} listed you as a founder${status === "pending" ? " — the band is waiting for admin approval." : "."}`,
      href: bandHref(band),
      dedupeKey: `band-founded:${band.id}`,
    });
    if (status === "pending") {
      await notify(tx, {
        userIds: await usersWithPermission(tx, "bands.manage"),
        exceptUserId: actor.userId,
        category: "admin",
        title: "New band awaiting approval",
        body: `${actor.displayName} wants to start “${band.name}” (${band.primaryGenre}).`,
        href: "/admin/bands?status=pending",
        dedupeKey: `band-pending:${band.id}`,
      });
    }
    return { id: band.id, slug: band.slug, status };
  });
}

/* ───────────────────────────── admin ───────────────────────────── */

export async function decideBand(
  db: DB,
  actor: Actor,
  bandId: string,
  decision: "approve" | "reject",
  reason?: string,
): Promise<void> {
  assertCan(actor, "bands.manage");
  if (decision !== "approve" && decision !== "reject") throw invalid("Unknown decision.");
  const why = decision === "reject" ? parse(reasonSchema, reason) : reason?.trim().slice(0, 400) || null;
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status !== "pending") throw conflict("This band has already been reviewed.");
    const now = new Date();
    const status: BandStatus = decision === "approve" ? "approved" : "rejected";
    await tx
      .update(bands)
      .set({ status, decidedBy: actor.userId, decidedAt: now, decisionReason: why })
      .where(eq(bands.id, band.id));
    const members = await activeMembers(tx, band.id);
    let memberIds = members.map((m) => m.userId);
    if (decision === "reject") memberIds = await endAllMemberships(tx, { ...band, status }, actor.userId, "Band request rejected");
    await audit(tx, {
      actorId: actor.userId,
      action: `band.${decision}`,
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, reason: why },
    });
    await notify(tx, {
      userIds: memberIds,
      exceptUserId: actor.userId,
      category: "band",
      title: decision === "approve" ? `${band.name} is now an official club band` : `${band.name} was not approved`,
      body: decision === "approve" ? "Your band is live in discovery. Time to book the room." : `Reason: ${why}`,
      href: decision === "approve" ? bandHref(band) : "/bands",
      dedupeKey: `band-decision:${band.id}`,
      email: { eyebrow: decision === "approve" ? "Band approved" : "Band not approved", cta: { label: "Open Dhwani", href: decision === "approve" ? bandHref(band) : "/bands" } },
    });
  });
}

export async function suspendBand(db: DB, actor: Actor, bandId: string, reason: string): Promise<void> {
  assertCan(actor, "bands.manage");
  const why = parse(reasonSchema, reason);
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status !== "approved") throw conflict("Only approved bands can be suspended.");
    await tx
      .update(bands)
      .set({ status: "suspended", decidedBy: actor.userId, decidedAt: new Date(), decisionReason: why })
      .where(eq(bands.id, band.id));
    await audit(tx, {
      actorId: actor.userId,
      action: "band.suspend",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, reason: why },
    });
    await notify(tx, {
      userIds: (await activeMembers(tx, band.id)).map((m) => m.userId),
      exceptUserId: actor.userId,
      category: "band",
      title: `${band.name} has been suspended`,
      body: `Reason: ${why}`,
      href: bandHref(band),
      dedupeKey: `band-suspended:${band.id}:${Date.now()}`,
      critical: true,
      email: { eyebrow: "Band suspended", tone: "important" },
    });
  });
}

export async function reactivateBand(db: DB, actor: Actor, bandId: string): Promise<void> {
  assertCan(actor, "bands.manage");
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status !== "suspended") throw conflict("This band is not suspended.");
    await tx
      .update(bands)
      .set({ status: "approved", decidedBy: actor.userId, decidedAt: new Date(), decisionReason: null })
      .where(eq(bands.id, band.id));
    await audit(tx, {
      actorId: actor.userId,
      action: "band.reactivate",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name },
    });
    await notify(tx, {
      userIds: (await activeMembers(tx, band.id)).map((m) => m.userId),
      exceptUserId: actor.userId,
      category: "band",
      title: `${band.name} is active again`,
      href: bandHref(band),
    });
  });
}

async function archiveInTx(tx: Tx, band: BandRow, actor: Actor, reason: string, action: "band.archive" | "band.disband") {
  if (band.status === "archived") throw conflict("This band is already archived.");
  const now = new Date();
  await tx
    .update(bands)
    .set({ status: "archived", archivedAt: now, decidedBy: actor.userId, decidedAt: now, decisionReason: reason })
    .where(eq(bands.id, band.id));
  const memberIds = await endAllMemberships(
    tx,
    band,
    actor.userId,
    action === "band.disband" ? "Band disbanded" : "Band archived",
  );
  await tx.delete(bandOpenPositions).where(eq(bandOpenPositions.bandId, band.id));
  await audit(tx, {
    actorId: actor.userId,
    action,
    entityType: "band",
    entityId: band.id,
    metadata: { name: band.name, reason, previousStatus: band.status, members: memberIds },
  });
  await notify(tx, {
    userIds: memberIds,
    exceptUserId: actor.userId,
    category: "band",
    title: action === "band.disband" ? `${band.name} has been disbanded` : `${band.name} has been archived`,
    body: `Reason: ${reason}. Your sessions and history are preserved.`,
    href: "/bands",
  });
}

/** Archive: memberships end (with history), bookings and activity stay as a permanent record. */
export async function archiveBand(db: DB, actor: Actor, bandId: string, reason: string): Promise<void> {
  assertCan(actor, "bands.manage");
  const why = parse(reasonSchema, reason);
  await mutate(db, async (tx) => archiveInTx(tx, await lockBand(tx, bandId), actor, why, "band.archive"));
}

export async function adminChangeLeader(db: DB, actor: Actor, bandId: string, userId: string): Promise<void> {
  assertCan(actor, "bands.manage");
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status === "archived" || band.status === "rejected") throw conflict("This band is no longer active.");
    const target = await activeMembership(tx, band.id, userId);
    if (!target) throw conflict("The new leader must be a current member of the band.");
    if (target.role === "leader") throw conflict("That member already leads the band.");
    await tx
      .update(bandMembers)
      .set({ role: "co_leader" })
      .where(and(eq(bandMembers.bandId, band.id), isNull(bandMembers.leftAt), eq(bandMembers.role, "leader")));
    await tx.update(bandMembers).set({ role: "leader" }).where(eq(bandMembers.id, target.id));
    await history(tx, {
      bandId: band.id,
      userId,
      action: "leadership_transferred",
      actorId: actor.userId,
      note: "Leader changed by an administrator",
    });
    await audit(tx, {
      actorId: actor.userId,
      action: "band.change_leader",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, newLeaderId: userId },
    });
    await notify(tx, {
      userIds: (await activeMembers(tx, band.id)).map((m) => m.userId),
      exceptUserId: actor.userId,
      category: "band",
      title: `${await displayName(tx, userId)} now leads ${band.name}`,
      body: "Leadership was changed by a club administrator.",
      href: bandHref(band),
    });
  });
}

export async function adminAddMember(
  db: DB,
  actor: Actor,
  bandId: string,
  userId: string,
  role: "co_leader" | "member" = "member",
): Promise<void> {
  assertCan(actor, "bands.manage");
  if (role !== "co_leader" && role !== "member") throw invalid("Unknown band role.");
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status === "archived" || band.status === "rejected") throw conflict("This band is no longer active.");
    const hasMembers = (await activeMembers(tx, band.id)).length > 0;
    // A band whose members were all removed needs a leader again.
    await joinBand(tx, band, userId, {
      role: hasMembers ? role : "leader",
      actorId: actor.userId,
      note: "Added by an administrator",
      skipUserLimit: true,
    });
    await audit(tx, {
      actorId: actor.userId,
      action: "band.admin_add_member",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, userId, role },
    });
    await notify(tx, {
      userIds: [userId],
      exceptUserId: actor.userId,
      category: "band",
      title: `You were added to ${band.name}`,
      body: "A club administrator added you to this band.",
      href: bandHref(band),
    });
  });
}

export async function adminRemoveMember(db: DB, actor: Actor, bandId: string, userId: string, reason?: string): Promise<void> {
  assertCan(actor, "bands.manage");
  const why = reason?.trim().slice(0, 400) || null;
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    const target = await activeMembership(tx, band.id, userId);
    if (!target) throw notFound("Band member");
    const members = await activeMembers(tx, band.id);
    if (target.role === "leader") {
      if (members.length > 1) throw conflict("Change the band leader before removing the current one.");
      throw conflict("This is the band's only member. Archive the band instead.");
    }
    await tx.update(bandMembers).set({ leftAt: new Date() }).where(eq(bandMembers.id, target.id));
    await history(tx, { bandId: band.id, userId, action: "removed", actorId: actor.userId, note: why ?? "Removed by an administrator" });
    await audit(tx, {
      actorId: actor.userId,
      action: "band.admin_remove_member",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, userId, reason: why },
    });
    await notify(tx, {
      userIds: [userId],
      exceptUserId: actor.userId,
      category: "band",
      title: `You were removed from ${band.name}`,
      body: why ? `Reason: ${why}` : "A club administrator removed you from this band.",
      href: "/bands",
    });
  });
}

/* ─────────────────────────── leader / co-leader ─────────────────────────── */

export async function updateBand(db: DB, actor: Actor, bandId: string, input: unknown): Promise<void> {
  const data = parse(updateBandSchema, input);
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    const role = await assertManager(tx, actor, band.id, { allowAdmin: true });
    if (band.status === "archived" || band.status === "rejected") throw conflict("This band is no longer active.");
    const patch: Partial<typeof bands.$inferInsert> = {};
    if (data.tagline !== undefined) patch.tagline = data.tagline;
    if (data.description !== undefined) patch.description = data.description;
    if (data.primaryGenre !== undefined) patch.primaryGenre = data.primaryGenre;
    if (data.rehearsalInfo !== undefined) patch.rehearsalInfo = data.rehearsalInfo;
    if (data.logoUrl !== undefined) patch.logoUrl = data.logoUrl;
    if (data.accentColor !== undefined) patch.accentColor = data.accentColor;
    if (data.instagramUrl !== undefined) patch.instagramUrl = data.instagramUrl;
    if (data.youtubeUrl !== undefined) patch.youtubeUrl = data.youtubeUrl;
    if (data.spotifyUrl !== undefined) patch.spotifyUrl = data.spotifyUrl;
    if (data.secondaryGenres !== undefined) {
      const primary = patch.primaryGenre ?? band.primaryGenre;
      patch.secondaryGenres = [...new Set(data.secondaryGenres)].filter((g) => g !== primary);
    }
    if (Object.keys(patch).length === 0) return;
    await tx.update(bands).set(patch).where(eq(bands.id, band.id));
    await audit(tx, {
      actorId: actor.userId,
      action: role === null ? "band.admin_update" : "band.update",
      entityType: "band",
      entityId: band.id,
      metadata: { fields: Object.keys(patch) },
    });
  });
}

export async function setOpenPositions(db: DB, actor: Actor, bandId: string, input: unknown): Promise<void> {
  const positions = parse(openPositionsSchema, input);
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    await assertManager(tx, actor, band.id, { allowAdmin: true });
    if (band.status === "archived" || band.status === "rejected") throw conflict("This band is no longer active.");
    await tx.delete(bandOpenPositions).where(eq(bandOpenPositions.bandId, band.id));
    if (positions.length > 0) {
      await tx.insert(bandOpenPositions).values(positions.map((p) => ({ bandId: band.id, role: p.role, note: p.note })));
    }
  });
}

/**
 * Invite a club member. If they already asked to join, the invitation simply accepts
 * that request. Returns what happened so the UI can say the right thing.
 */
export async function inviteMember(db: DB, actor: Actor, bandId: string, input: unknown): Promise<{ outcome: "invited" | "joined" }> {
  const data = parse(inviteSchema, input);
  return mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    await assertManager(tx, actor, band.id);
    if (band.status !== "approved" && band.status !== "pending") throw conflict("This band can't invite members right now.");
    if (data.inviteeId === actor.userId) throw invalid("You're already in the band.");
    const invitee = await loadActor(tx, data.inviteeId);
    if (!invitee || invitee.state !== "active") throw conflict("That person is not an active club member.");
    if (await activeMembership(tx, band.id, data.inviteeId)) throw conflict("That person is already a member of this band.");

    const [request] = await tx
      .select()
      .from(bandJoinRequests)
      .where(
        and(
          eq(bandJoinRequests.bandId, band.id),
          eq(bandJoinRequests.userId, data.inviteeId),
          eq(bandJoinRequests.status, "pending"),
        ),
      );
    if (request) {
      await joinBand(tx, band, data.inviteeId, {
        instrument: data.role ?? request.desiredRole,
        actorId: actor.userId,
        note: "Join request accepted",
      });
      await notify(tx, {
        userIds: [data.inviteeId],
        category: "band",
        title: `You're in! Welcome to ${band.name}`,
        body: `${actor.displayName} accepted your request to join.`,
        href: bandHref(band),
        dedupeKey: `band-joined:${band.id}:${request.id}`,
      });
      return { outcome: "joined" as const };
    }

    const [dupe] = await tx
      .select({ id: bandInvitations.id })
      .from(bandInvitations)
      .where(
        and(
          eq(bandInvitations.bandId, band.id),
          eq(bandInvitations.inviteeId, data.inviteeId),
          eq(bandInvitations.status, "pending"),
        ),
      );
    if (dupe) throw conflict("That person already has a pending invitation to this band.");

    const [inv] = await tx
      .insert(bandInvitations)
      .values({
        bandId: band.id,
        inviteeId: data.inviteeId,
        inviterId: actor.userId,
        role: data.role ?? null,
        message: data.message,
      })
      .returning({ id: bandInvitations.id });
    await notify(tx, {
      userIds: [data.inviteeId],
      category: "band",
      title: `${band.name} invited you to join`,
      body: data.message ?? `${actor.displayName} wants you in the band.`,
      href: bandHref(band),
      dedupeKey: `band-invite:${inv!.id}`,
      email: { eyebrow: "Band invitation", cta: { label: "See the invitation", href: bandHref(band) } },
    });
    return { outcome: "invited" as const };
  });
}

export async function cancelInvitation(db: DB, actor: Actor, invitationId: string): Promise<void> {
  assertActiveMember(actor);
  if (!isUuid(invitationId)) throw notFound("Invitation");
  await mutate(db, async (tx) => {
    const [inv] = await tx.select().from(bandInvitations).where(eq(bandInvitations.id, invitationId)).for("update");
    if (!inv) throw notFound("Invitation");
    await assertManager(tx, actor, inv.bandId, { allowAdmin: true });
    if (inv.status !== "pending") throw conflict("That invitation is no longer pending.");
    await tx
      .update(bandInvitations)
      .set({ status: "withdrawn", respondedAt: new Date() })
      .where(eq(bandInvitations.id, inv.id));
  });
}

export async function decideJoinRequest(
  db: DB,
  actor: Actor,
  requestId: string,
  decision: "accept" | "reject",
): Promise<void> {
  assertActiveMember(actor);
  if (decision !== "accept" && decision !== "reject") throw invalid("Unknown decision.");
  if (!isUuid(requestId)) throw notFound("Join request");
  await mutate(db, async (tx) => {
    const [peek] = await tx.select({ bandId: bandJoinRequests.bandId }).from(bandJoinRequests).where(eq(bandJoinRequests.id, requestId));
    if (!peek) throw notFound("Join request");
    const band = await lockBand(tx, peek.bandId);
    await assertManager(tx, actor, band.id);
    const [req] = await tx.select().from(bandJoinRequests).where(eq(bandJoinRequests.id, requestId)).for("update");
    if (!req || req.status !== "pending") throw conflict("That request has already been handled.");

    if (decision === "accept") {
      if (band.status !== "approved") throw conflict("This band can't accept members right now.");
      await joinBand(tx, band, req.userId, { instrument: req.desiredRole, actorId: actor.userId, note: "Join request accepted" });
      await notify(tx, {
        userIds: [req.userId],
        category: "band",
        title: `You're in! Welcome to ${band.name}`,
        body: `${actor.displayName} accepted your request to join.`,
        href: bandHref(band),
        dedupeKey: `band-joined:${band.id}:${req.id}`,
        email: { eyebrow: "Join request accepted" },
      });
      await notify(tx, {
        userIds: (await activeMembers(tx, band.id)).map((m) => m.userId).filter((id) => id !== req.userId),
        exceptUserId: actor.userId,
        category: "band",
        title: `${await displayName(tx, req.userId)} joined ${band.name}`,
        href: bandHref(band),
        dedupeKey: `band-member-joined:${band.id}:${req.id}`,
      });
    } else {
      await tx
        .update(bandJoinRequests)
        .set({ status: "rejected", decidedAt: new Date(), decidedBy: actor.userId })
        .where(eq(bandJoinRequests.id, req.id));
      await notify(tx, {
        userIds: [req.userId],
        category: "band",
        title: `${band.name} declined your request`,
        body: "Don't stop here — plenty of bands are looking for members.",
        href: "/bands",
        dedupeKey: `band-request-rejected:${req.id}`,
      });
    }
  });
}

export async function removeMember(db: DB, actor: Actor, bandId: string, userId: string): Promise<void> {
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    const myRole = await assertManager(tx, actor, band.id);
    if (userId === actor.userId) throw invalid("Use “Leave band” to remove yourself.");
    const target = await activeMembership(tx, band.id, userId);
    if (!target) throw notFound("Band member");
    if (target.role === "leader") throw forbidden("The band leader can't be removed.");
    if (myRole === "co_leader" && target.role !== "member") throw forbidden("Co-leaders can only remove regular members.");
    await tx.update(bandMembers).set({ leftAt: new Date() }).where(eq(bandMembers.id, target.id));
    await history(tx, { bandId: band.id, userId, action: "removed", actorId: actor.userId });
    await audit(tx, {
      actorId: actor.userId,
      action: "band.remove_member",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, userId },
    });
    await notify(tx, {
      userIds: [userId],
      category: "band",
      title: `You were removed from ${band.name}`,
      body: "Your past sessions with the band stay on your record.",
      href: "/bands",
    });
  });
}

export async function changeMemberRole(
  db: DB,
  actor: Actor,
  bandId: string,
  userId: string,
  role: "co_leader" | "member",
): Promise<void> {
  if (role !== "co_leader" && role !== "member") throw invalid("Unknown band role.");
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    await assertManager(tx, actor, band.id, { leaderOnly: true });
    if (userId === actor.userId) throw invalid("Transfer leadership to change your own role.");
    const target = await activeMembership(tx, band.id, userId);
    if (!target) throw notFound("Band member");
    if (target.role === "leader") throw forbidden("Use “Transfer leadership” to change the leader.");
    if (target.role === role) return;
    await tx.update(bandMembers).set({ role }).where(eq(bandMembers.id, target.id));
    await history(tx, {
      bandId: band.id,
      userId,
      action: "role_changed",
      actorId: actor.userId,
      note: `${target.role} → ${role}`,
    });
    await notify(tx, {
      userIds: [userId],
      category: "band",
      title: role === "co_leader" ? `You're now a co-leader of ${band.name}` : `Your role in ${band.name} changed`,
      href: bandHref(band),
    });
  });
}

export async function transferLeadership(db: DB, actor: Actor, bandId: string, toUserId: string): Promise<void> {
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    await assertManager(tx, actor, band.id, { leaderOnly: true });
    if (toUserId === actor.userId) throw invalid("You already lead this band.");
    const target = await activeMembership(tx, band.id, toUserId);
    if (!target) throw conflict("Leadership can only go to a current member of the band.");
    const targetActor = await loadActor(tx, toUserId);
    if (!targetActor || targetActor.state !== "active") throw conflict("That person is not an active club member.");
    const mine = await activeMembership(tx, band.id, actor.userId);
    await tx.update(bandMembers).set({ role: "leader" }).where(eq(bandMembers.id, target.id));
    await tx.update(bandMembers).set({ role: "co_leader" }).where(eq(bandMembers.id, mine!.id));
    await history(tx, {
      bandId: band.id,
      userId: toUserId,
      action: "leadership_transferred",
      actorId: actor.userId,
      note: `From ${actor.displayName}`,
    });
    await audit(tx, {
      actorId: actor.userId,
      action: "band.transfer_leadership",
      entityType: "band",
      entityId: band.id,
      metadata: { name: band.name, from: actor.userId, to: toUserId },
    });
    await notify(tx, {
      userIds: (await activeMembers(tx, band.id)).map((m) => m.userId),
      exceptUserId: actor.userId,
      category: "band",
      title: `${targetActor.displayName} now leads ${band.name}`,
      body: `${actor.displayName} handed over leadership.`,
      href: bandHref(band),
    });
  });
}

/** Leader explicitly ends the band. History and bookings are kept. */
export async function disbandBand(db: DB, actor: Actor, bandId: string): Promise<void> {
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    await assertManager(tx, actor, band.id, { leaderOnly: true });
    await archiveInTx(tx, band, actor, "Disbanded by the band leader", "band.disband");
  });
}

/* ───────────────────────────── member ───────────────────────────── */

export async function requestToJoin(db: DB, actor: Actor, bandId: string, input: unknown = {}): Promise<{ outcome: "requested" | "joined" }> {
  assertActiveMember(actor);
  const data = parse(joinRequestSchema, input);
  return mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    if (band.status !== "approved") {
      // Don't reveal bands the viewer can't see.
      if (band.status === "suspended") throw conflict("This band isn't accepting members right now.");
      throw notFound("Band");
    }
    if (await activeMembership(tx, band.id, actor.userId)) throw conflict("You're already a member of this band.");

    const [invite] = await tx
      .select()
      .from(bandInvitations)
      .where(
        and(
          eq(bandInvitations.bandId, band.id),
          eq(bandInvitations.inviteeId, actor.userId),
          eq(bandInvitations.status, "pending"),
        ),
      );
    if (invite) {
      await joinBand(tx, band, actor.userId, {
        instrument: data.desiredRole ?? invite.role,
        actorId: actor.userId,
        note: "Invitation accepted",
      });
      await notify(tx, {
        userIds: await managerIds(tx, band.id),
        exceptUserId: actor.userId,
        category: "band",
        title: `${actor.displayName} joined ${band.name}`,
        body: "They accepted the band's invitation.",
        href: bandHref(band),
        dedupeKey: `band-invite-accepted:${invite.id}`,
      });
      return { outcome: "joined" as const };
    }

    const [dupe] = await tx
      .select({ id: bandJoinRequests.id })
      .from(bandJoinRequests)
      .where(
        and(
          eq(bandJoinRequests.bandId, band.id),
          eq(bandJoinRequests.userId, actor.userId),
          eq(bandJoinRequests.status, "pending"),
        ),
      );
    if (dupe) throw conflict("You already have a pending request to join this band.");

    const settings = await getSettings(tx);
    if ((await countUserBands(tx, actor.userId)) >= settings.bands.maxBandsPerMember) {
      throw conflict(`You can be in at most ${settings.bands.maxBandsPerMember} bands. Leave one first.`);
    }
    if ((await activeMembers(tx, band.id)).length >= settings.bands.maxMembersPerBand) {
      throw conflict("This band is full.");
    }

    const [req] = await tx
      .insert(bandJoinRequests)
      .values({ bandId: band.id, userId: actor.userId, desiredRole: data.desiredRole ?? null, message: data.message })
      .returning({ id: bandJoinRequests.id });
    await notify(tx, {
      userIds: await managerIds(tx, band.id),
      category: "band",
      title: `${actor.displayName} wants to join ${band.name}`,
      body: data.message ?? undefined,
      href: bandHref(band),
      dedupeKey: `band-join-request:${req!.id}`,
      email: { eyebrow: "Join request", cta: { label: "Review request", href: bandHref(band) } },
    });
    return { outcome: "requested" as const };
  });
}

export async function withdrawJoinRequest(db: DB, actor: Actor, requestId: string): Promise<void> {
  assertActiveMember(actor);
  if (!isUuid(requestId)) throw notFound("Join request");
  await mutate(db, async (tx) => {
    const [req] = await tx.select().from(bandJoinRequests).where(eq(bandJoinRequests.id, requestId)).for("update");
    if (!req || req.userId !== actor.userId) throw notFound("Join request");
    if (req.status !== "pending") throw conflict("That request has already been handled.");
    await tx
      .update(bandJoinRequests)
      .set({ status: "withdrawn", decidedAt: new Date() })
      .where(eq(bandJoinRequests.id, req.id));
  });
}

export async function respondToInvitation(
  db: DB,
  actor: Actor,
  invitationId: string,
  decision: "accept" | "reject",
): Promise<void> {
  assertActiveMember(actor);
  if (decision !== "accept" && decision !== "reject") throw invalid("Unknown decision.");
  if (!isUuid(invitationId)) throw notFound("Invitation");
  await mutate(db, async (tx) => {
    const [peek] = await tx
      .select({ bandId: bandInvitations.bandId, inviteeId: bandInvitations.inviteeId })
      .from(bandInvitations)
      .where(eq(bandInvitations.id, invitationId));
    if (!peek || peek.inviteeId !== actor.userId) throw notFound("Invitation");
    const band = await lockBand(tx, peek.bandId);
    const [inv] = await tx.select().from(bandInvitations).where(eq(bandInvitations.id, invitationId)).for("update");
    if (!inv || inv.status !== "pending") throw conflict("That invitation is no longer open.");

    if (decision === "accept") {
      if (band.status !== "approved" && band.status !== "pending") {
        throw conflict("This band isn't accepting members right now.");
      }
      await joinBand(tx, band, actor.userId, { instrument: inv.role, actorId: actor.userId, note: "Invitation accepted" });
      await notify(tx, {
        userIds: [...new Set([inv.inviterId, ...(await managerIds(tx, band.id))])],
        exceptUserId: actor.userId,
        category: "band",
        title: `${actor.displayName} joined ${band.name}`,
        body: "They accepted the band's invitation.",
        href: bandHref(band),
        dedupeKey: `band-invite-accepted:${inv.id}`,
      });
    } else {
      await tx
        .update(bandInvitations)
        .set({ status: "rejected", respondedAt: new Date() })
        .where(eq(bandInvitations.id, inv.id));
      await notify(tx, {
        userIds: [inv.inviterId],
        exceptUserId: actor.userId,
        category: "band",
        title: `${actor.displayName} declined the invitation to ${band.name}`,
        href: bandHref(band),
        dedupeKey: `band-invite-rejected:${inv.id}`,
      });
    }
  });
}

/**
 * Leave a band. The leader cannot walk away while others remain (transfer first), and a
 * sole member has to disband explicitly — a band never becomes leaderless by accident.
 * Deliberately NOT gated on club membership state: a suspended member may still leave.
 */
export async function leaveBand(db: DB, actor: Actor, bandId: string): Promise<void> {
  await mutate(db, async (tx) => {
    const band = await lockBand(tx, bandId);
    const mine = await activeMembership(tx, band.id, actor.userId);
    if (!mine) throw conflict("You're not a member of this band.");
    const members = await activeMembers(tx, band.id);
    if (mine.role === "leader") {
      const otherLeaders = members.filter((m) => m.role === "leader" && m.userId !== actor.userId).length;
      if (otherLeaders === 0) {
        if (members.length > 1) throw conflict("Transfer leadership to another member before you leave.");
        throw conflict("You're the only member. Disband the band instead of leaving it.");
      }
    }
    await tx.update(bandMembers).set({ leftAt: new Date() }).where(eq(bandMembers.id, mine.id));
    await history(tx, { bandId: band.id, userId: actor.userId, action: "left", actorId: actor.userId });
    await notify(tx, {
      userIds: await managerIds(tx, band.id),
      exceptUserId: actor.userId,
      category: "band",
      title: `${actor.displayName} left ${band.name}`,
      href: bandHref(band),
    });
  });
}

/* ───────────────────────────── queries ───────────────────────────── */

export type BandMemberView = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: BandMemberRole;
  instrument: MusicalRole | null;
  primaryRole: MusicalRole | null;
  joinedAt: string;
};

async function membersOf(db: DB | Tx, bandIds: string[]): Promise<Map<string, BandMemberView[]>> {
  const map = new Map<string, BandMemberView[]>();
  if (bandIds.length === 0) return map;
  const rows = await db
    .select({
      bandId: bandMembers.bandId,
      userId: bandMembers.userId,
      role: bandMembers.role,
      instrument: bandMembers.instrument,
      joinedAt: bandMembers.joinedAt,
      displayName: userProfiles.displayName,
      avatarUrl: userProfiles.avatarUrl,
      primaryRole: userProfiles.primaryRole,
      name: users.name,
      image: users.image,
    })
    .from(bandMembers)
    .innerJoin(users, eq(users.id, bandMembers.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, bandMembers.userId))
    .where(and(inArray(bandMembers.bandId, bandIds), isNull(bandMembers.leftAt)))
    .orderBy(
      sql`CASE ${bandMembers.role} WHEN 'leader' THEN 0 WHEN 'co_leader' THEN 1 ELSE 2 END`,
      asc(bandMembers.joinedAt),
    );
  for (const r of rows) {
    const list = map.get(r.bandId) ?? [];
    list.push({
      userId: r.userId,
      displayName: r.displayName ?? r.name,
      avatarUrl: r.avatarUrl ?? r.image,
      role: r.role,
      instrument: r.instrument,
      primaryRole: r.primaryRole,
      joinedAt: r.joinedAt.toISOString(),
    });
    map.set(r.bandId, list);
  }
  return map;
}

async function positionsOf(db: DB | Tx, bandIds: string[]) {
  const map = new Map<string, Array<{ role: MusicalRole; note: string | null }>>();
  if (bandIds.length === 0) return map;
  const rows = await db
    .select()
    .from(bandOpenPositions)
    .where(inArray(bandOpenPositions.bandId, bandIds))
    .orderBy(asc(bandOpenPositions.createdAt));
  for (const r of rows) {
    const list = map.get(r.bandId) ?? [];
    list.push({ role: r.role, note: r.note });
    map.set(r.bandId, list);
  }
  return map;
}

async function relationsOf(db: DB | Tx, userId: string, bandIds: string[]): Promise<Map<string, ViewerRelation>> {
  const map = new Map<string, ViewerRelation>();
  if (bandIds.length === 0) return map;
  const [invited, requested, member] = await Promise.all([
    db
      .select({ bandId: bandInvitations.bandId })
      .from(bandInvitations)
      .where(
        and(
          eq(bandInvitations.inviteeId, userId),
          eq(bandInvitations.status, "pending"),
          inArray(bandInvitations.bandId, bandIds),
        ),
      ),
    db
      .select({ bandId: bandJoinRequests.bandId })
      .from(bandJoinRequests)
      .where(
        and(
          eq(bandJoinRequests.userId, userId),
          eq(bandJoinRequests.status, "pending"),
          inArray(bandJoinRequests.bandId, bandIds),
        ),
      ),
    db
      .select({ bandId: bandMembers.bandId })
      .from(bandMembers)
      .where(and(eq(bandMembers.userId, userId), isNull(bandMembers.leftAt), inArray(bandMembers.bandId, bandIds))),
  ]);
  for (const r of invited) map.set(r.bandId, "invited");
  for (const r of requested) map.set(r.bandId, "requested");
  for (const r of member) map.set(r.bandId, "member");
  return map;
}

export type BandCard = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string;
  primaryGenre: string;
  secondaryGenres: string[];
  logoUrl: string | null;
  accentColor: string;
  createdAt: string;
  memberCount: number;
  members: Array<Pick<BandMemberView, "userId" | "displayName" | "avatarUrl" | "role">>;
  openPositions: Array<{ role: MusicalRole; note: string | null }>;
  /** Attended sessions in the last 30 days — never raw booking counts. */
  recentSessions: number;
  activity: "hot" | "active" | "quiet";
  relation: ViewerRelation;
};

/** Discovery: approved bands only. */
export async function discoverBands(db: DB, viewer: Actor, input: unknown = {}): Promise<BandCard[]> {
  assertActiveMember(viewer);
  const f = parse(discoverBandsSchema, input);
  const since = new Date(Date.now() - 30 * 86_400_000);

  const conditions = [eq(bands.status, "approved")];
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conditions.push(
      or(
        ilike(bands.name, like),
        ilike(bands.description, like),
        ilike(bands.primaryGenre, like),
        ilike(bands.tagline, like),
        sql`EXISTS (SELECT 1 FROM unnest(${bands.secondaryGenres}) g WHERE g ILIKE ${like})`,
      )!,
    );
  }
  if (f.genre) {
    conditions.push(
      or(
        sql`lower(${bands.primaryGenre}) = lower(${f.genre})`,
        sql`EXISTS (SELECT 1 FROM unnest(${bands.secondaryGenres}) g WHERE lower(g) = lower(${f.genre}))`,
      )!,
    );
  }
  if (f.role) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM band_open_positions op WHERE op.band_id = "bands"."id" AND op.role = ${f.role})`,
    );
  } else if (f.openOnly) {
    conditions.push(sql`EXISTS (SELECT 1 FROM band_open_positions op WHERE op.band_id = "bands"."id")`);
  }

  // NB: Drizzle omits table qualifiers in single-table selects, so correlated subqueries
  // must spell out "bands"."id" themselves.
  const memberCount = sql<number>`(SELECT count(*)::int FROM band_members bm WHERE bm.band_id = "bands"."id" AND bm.left_at IS NULL)`;
  const recentSessions = sql<number>`(SELECT count(*)::int FROM band_activities ba WHERE ba.band_id = "bands"."id" AND ba.revoked_at IS NULL AND ba.occurred_at >= ${since})`;

  const rows = await db
    .select({ band: bands, memberCount: memberCount.as("member_count"), recentSessions: recentSessions.as("recent_sessions") })
    .from(bands)
    .where(and(...conditions))
    .orderBy(
      ...(f.sort === "recent"
        ? [desc(bands.createdAt)]
        : f.sort === "name"
          ? [sql`lower(${bands.name})`]
          : f.sort === "members"
            ? [sql`member_count DESC`, sql`lower(${bands.name})`]
            : [sql`recent_sessions DESC`, sql`member_count DESC`, sql`lower(${bands.name})`]),
    )
    .limit(200);

  const ids = rows.map((r) => r.band.id);
  const [members, positions, relations] = await Promise.all([
    membersOf(db, ids),
    positionsOf(db, ids),
    relationsOf(db, viewer.userId, ids),
  ]);
  return rows.map(({ band, memberCount: mc, recentSessions: rs }) => ({
    id: band.id,
    slug: band.slug,
    name: band.name,
    tagline: band.tagline,
    description: band.description,
    primaryGenre: band.primaryGenre,
    secondaryGenres: band.secondaryGenres,
    logoUrl: band.logoUrl,
    accentColor: band.accentColor,
    createdAt: band.createdAt.toISOString(),
    memberCount: mc,
    members: (members.get(band.id) ?? []).slice(0, 5).map((m) => ({
      userId: m.userId,
      displayName: m.displayName,
      avatarUrl: m.avatarUrl,
      role: m.role,
    })),
    openPositions: positions.get(band.id) ?? [],
    recentSessions: rs,
    activity: rs >= 6 ? "hot" : rs >= 1 ? "active" : "quiet",
    relation: relations.get(band.id) ?? null,
  }));
}

/** Distinct genres across approved bands, for the discovery filter. */
export async function listBandGenres(db: DB, viewer: Actor): Promise<string[]> {
  assertActiveMember(viewer);
  const rows = await db.execute<{ genre: string }>(sql`
    SELECT DISTINCT genre FROM (
      SELECT ${bands.primaryGenre} AS genre FROM ${bands} WHERE ${bands.status} = 'approved'
      UNION ALL
      SELECT unnest(${bands.secondaryGenres}) FROM ${bands} WHERE ${bands.status} = 'approved'
    ) g ORDER BY genre`);
  return rows.rows.map((r) => r.genre);
}

export async function getBandBySlug(db: DB, viewer: Actor, slug: string) {
  assertActiveMember(viewer);
  const [band] = await db.select().from(bands).where(eq(bands.slug, slug));
  if (!band) throw notFound("Band");

  const members = (await membersOf(db, [band.id])).get(band.id) ?? [];
  const mine = members.find((m) => m.userId === viewer.userId) ?? null;
  const isAdmin = can(viewer, "bands.manage");
  // Unapproved bands exist only for their own members and band admins.
  if (band.status !== "approved" && !mine && !isAdmin) throw notFound("Band");

  const isManager = mine?.role === "leader" || mine?.role === "co_leader";
  const insider = Boolean(mine) || isAdmin;
  const now = new Date();
  const since30 = new Date(now.getTime() - 30 * 86_400_000);

  const [positions, relations, [stats], [bookingStats], upcoming] = await Promise.all([
    positionsOf(db, [band.id]),
    relationsOf(db, viewer.userId, [band.id]),
    db
      .select({
        sessions: sql<number>`count(*)::int`,
        minutes: sql<number>`coalesce(sum(${bandActivities.durationMinutes}), 0)::int`,
        last30: sql<number>`(count(*) FILTER (WHERE ${bandActivities.occurredAt} >= ${since30}))::int`,
        lastActiveAt: sql<Date | null>`max(${bandActivities.occurredAt})`,
      })
      .from(bandActivities)
      .where(and(eq(bandActivities.bandId, band.id), isNull(bandActivities.revokedAt))),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(bookings)
      .where(and(eq(bookings.bandId, band.id), inArray(bookings.status, ["confirmed", "completed", "no_show"]))),
    db
      .select({
        id: bookings.id,
        title: bookings.title,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        status: bookings.status,
      })
      .from(bookings)
      .where(
        and(
          eq(bookings.bandId, band.id),
          gte(bookings.endsAt, now),
          inArray(bookings.status, insider ? ["confirmed", "pending"] : ["confirmed"]),
        ),
      )
      .orderBy(asc(bookings.startsAt))
      .limit(10),
  ]);

  const actorProfile = alias(userProfiles, "actor_profile");
  const historyRows = insider
    ? await db
        .select({
          id: bandMembershipHistory.id,
          userId: bandMembershipHistory.userId,
          action: bandMembershipHistory.action,
          note: bandMembershipHistory.note,
          createdAt: bandMembershipHistory.createdAt,
          displayName: userProfiles.displayName,
          name: users.name,
          actorName: actorProfile.displayName,
        })
        .from(bandMembershipHistory)
        .innerJoin(users, eq(users.id, bandMembershipHistory.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, bandMembershipHistory.userId))
        .leftJoin(actorProfile, eq(actorProfile.userId, bandMembershipHistory.actorId))
        .where(eq(bandMembershipHistory.bandId, band.id))
        .orderBy(desc(bandMembershipHistory.createdAt))
        .limit(50)
    : [];

  let pendingRequests: Array<{
    id: string;
    userId: string;
    displayName: string;
    avatarUrl: string | null;
    primaryRole: MusicalRole | null;
    desiredRole: MusicalRole | null;
    message: string | null;
    createdAt: string;
  }> = [];
  let pendingInvitations: Array<{
    id: string;
    inviteeId: string;
    displayName: string;
    avatarUrl: string | null;
    role: MusicalRole | null;
    message: string | null;
    createdAt: string;
  }> = [];
  if (isManager || isAdmin) {
    const [reqs, invs] = await Promise.all([
      db
        .select({
          id: bandJoinRequests.id,
          userId: bandJoinRequests.userId,
          desiredRole: bandJoinRequests.desiredRole,
          message: bandJoinRequests.message,
          createdAt: bandJoinRequests.createdAt,
          displayName: userProfiles.displayName,
          avatarUrl: userProfiles.avatarUrl,
          primaryRole: userProfiles.primaryRole,
          name: users.name,
          image: users.image,
        })
        .from(bandJoinRequests)
        .innerJoin(users, eq(users.id, bandJoinRequests.userId))
        .leftJoin(userProfiles, eq(userProfiles.userId, bandJoinRequests.userId))
        .where(and(eq(bandJoinRequests.bandId, band.id), eq(bandJoinRequests.status, "pending")))
        .orderBy(asc(bandJoinRequests.createdAt)),
      db
        .select({
          id: bandInvitations.id,
          inviteeId: bandInvitations.inviteeId,
          role: bandInvitations.role,
          message: bandInvitations.message,
          createdAt: bandInvitations.createdAt,
          displayName: userProfiles.displayName,
          avatarUrl: userProfiles.avatarUrl,
          name: users.name,
          image: users.image,
        })
        .from(bandInvitations)
        .innerJoin(users, eq(users.id, bandInvitations.inviteeId))
        .leftJoin(userProfiles, eq(userProfiles.userId, bandInvitations.inviteeId))
        .where(and(eq(bandInvitations.bandId, band.id), eq(bandInvitations.status, "pending")))
        .orderBy(asc(bandInvitations.createdAt)),
    ]);
    pendingRequests = reqs.map((r) => ({
      id: r.id,
      userId: r.userId,
      displayName: r.displayName ?? r.name,
      avatarUrl: r.avatarUrl ?? r.image,
      primaryRole: r.primaryRole,
      desiredRole: r.desiredRole,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
    }));
    pendingInvitations = invs.map((r) => ({
      id: r.id,
      inviteeId: r.inviteeId,
      displayName: r.displayName ?? r.name,
      avatarUrl: r.avatarUrl ?? r.image,
      role: r.role,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  const [myInvitation] = await db
    .select({ id: bandInvitations.id, message: bandInvitations.message, role: bandInvitations.role })
    .from(bandInvitations)
    .where(
      and(
        eq(bandInvitations.bandId, band.id),
        eq(bandInvitations.inviteeId, viewer.userId),
        eq(bandInvitations.status, "pending"),
      ),
    );
  const [myRequest] = await db
    .select({ id: bandJoinRequests.id })
    .from(bandJoinRequests)
    .where(
      and(
        eq(bandJoinRequests.bandId, band.id),
        eq(bandJoinRequests.userId, viewer.userId),
        eq(bandJoinRequests.status, "pending"),
      ),
    );

  const relation = relations.get(band.id) ?? null;
  const leaderCount = members.filter((m) => m.role === "leader").length;
  const soleLeader = mine?.role === "leader" && leaderCount === 1;
  return {
    id: band.id,
    slug: band.slug,
    name: band.name,
    tagline: band.tagline,
    description: band.description,
    primaryGenre: band.primaryGenre,
    secondaryGenres: band.secondaryGenres,
    logoUrl: band.logoUrl,
    accentColor: band.accentColor,
    rehearsalInfo: band.rehearsalInfo,
    instagramUrl: band.instagramUrl,
    youtubeUrl: band.youtubeUrl,
    spotifyUrl: band.spotifyUrl,
    status: band.status as BandStatus,
    decisionReason: insider ? band.decisionReason : null,
    createdAt: band.createdAt.toISOString(),
    archivedAt: band.archivedAt?.toISOString() ?? null,
    members,
    leader: members.find((m) => m.role === "leader") ?? null,
    openPositions: positions.get(band.id) ?? [],
    stats: {
      memberCount: members.length,
      /** Verified, attended rehearsals. */
      sessions: stats?.sessions ?? 0,
      hours: Math.round(((stats?.minutes ?? 0) / 60) * 10) / 10,
      sessionsLast30Days: stats?.last30 ?? 0,
      lastActiveAt: stats?.lastActiveAt ? new Date(stats.lastActiveAt).toISOString() : null,
      /** Reservations made — shown separately from attended sessions. */
      bookings: bookingStats?.total ?? 0,
    },
    upcomingSessions: upcoming.map((b) => ({
      id: b.id,
      title: b.title,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      status: b.status,
    })),
    history: historyRows.map((h) => ({
      id: h.id,
      userId: h.userId,
      displayName: h.displayName ?? h.name,
      action: h.action,
      note: h.note,
      actorName: h.actorName,
      createdAt: h.createdAt.toISOString(),
    })),
    pendingRequests,
    pendingInvitations,
    viewer: {
      relation,
      role: (mine?.role ?? null) as BandMemberRole | null,
      invitationId: myInvitation?.id ?? null,
      invitationMessage: myInvitation?.message ?? null,
      requestId: myRequest?.id ?? null,
      isLeader: mine?.role === "leader",
      canManage: isManager && band.status !== "archived" && band.status !== "rejected",
      canAdmin: isAdmin,
      canRequest: band.status === "approved" && relation === null,
      /** A sole leader must transfer leadership (or disband) before leaving. */
      canLeave: Boolean(mine) && !soleLeader,
      mustTransferToLeave: Boolean(soleLeader) && members.length > 1,
      canDisband: mine?.role === "leader" && band.status !== "archived",
      canBook: Boolean(mine) && band.status === "approved",
    },
  };
}
export type BandProfile = Awaited<ReturnType<typeof getBandBySlug>>;

/** Bands the user currently belongs to (any live status, so pending ones show up too). */
export async function listMyBands(db: DB, userId: string) {
  const rows = await db
    .select({
      band: bands,
      role: bandMembers.role,
      joinedAt: bandMembers.joinedAt,
      memberCount: sql<number>`(SELECT count(*)::int FROM band_members bm WHERE bm.band_id = "bands"."id" AND bm.left_at IS NULL)`,
    })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(eq(bandMembers.userId, userId), isNull(bandMembers.leftAt), inArray(bands.status, LIVE_STATUSES)))
    .orderBy(sql`lower(${bands.name})`);
  const ids = rows.map((r) => r.band.id);
  const members = await membersOf(db, ids);
  return rows.map((r) => ({
    id: r.band.id,
    slug: r.band.slug,
    name: r.band.name,
    tagline: r.band.tagline,
    primaryGenre: r.band.primaryGenre,
    logoUrl: r.band.logoUrl,
    accentColor: r.band.accentColor,
    status: r.band.status as BandStatus,
    role: r.role as BandMemberRole,
    joinedAt: r.joinedAt.toISOString(),
    memberCount: r.memberCount,
    members: (members.get(r.band.id) ?? []).slice(0, 5).map((m) => ({
      userId: m.userId,
      displayName: m.displayName,
      avatarUrl: m.avatarUrl,
      role: m.role,
    })),
  }));
}
export type MyBand = Awaited<ReturnType<typeof listMyBands>>[number];

/** Everything band-related waiting on, or sent by, this member. */
export async function listMyBandInbox(db: DB, userId: string) {
  const inviterProfile = alias(userProfiles, "inviter_profile");
  const [invitations, myRequests, toDecide] = await Promise.all([
    db
      .select({
        id: bandInvitations.id,
        role: bandInvitations.role,
        message: bandInvitations.message,
        createdAt: bandInvitations.createdAt,
        bandId: bands.id,
        bandName: bands.name,
        bandSlug: bands.slug,
        bandGenre: bands.primaryGenre,
        accentColor: bands.accentColor,
        logoUrl: bands.logoUrl,
        inviterName: inviterProfile.displayName,
      })
      .from(bandInvitations)
      .innerJoin(bands, eq(bands.id, bandInvitations.bandId))
      .leftJoin(inviterProfile, eq(inviterProfile.userId, bandInvitations.inviterId))
      .where(
        and(
          eq(bandInvitations.inviteeId, userId),
          eq(bandInvitations.status, "pending"),
          inArray(bands.status, ["approved", "pending"]),
        ),
      )
      .orderBy(desc(bandInvitations.createdAt)),
    db
      .select({
        id: bandJoinRequests.id,
        desiredRole: bandJoinRequests.desiredRole,
        message: bandJoinRequests.message,
        createdAt: bandJoinRequests.createdAt,
        bandId: bands.id,
        bandName: bands.name,
        bandSlug: bands.slug,
        bandGenre: bands.primaryGenre,
        accentColor: bands.accentColor,
        logoUrl: bands.logoUrl,
      })
      .from(bandJoinRequests)
      .innerJoin(bands, eq(bands.id, bandJoinRequests.bandId))
      .where(and(eq(bandJoinRequests.userId, userId), eq(bandJoinRequests.status, "pending")))
      .orderBy(desc(bandJoinRequests.createdAt)),
    db
      .select({
        id: bandJoinRequests.id,
        userId: bandJoinRequests.userId,
        desiredRole: bandJoinRequests.desiredRole,
        message: bandJoinRequests.message,
        createdAt: bandJoinRequests.createdAt,
        bandId: bands.id,
        bandName: bands.name,
        bandSlug: bands.slug,
        accentColor: bands.accentColor,
        displayName: userProfiles.displayName,
        avatarUrl: userProfiles.avatarUrl,
        primaryRole: userProfiles.primaryRole,
        name: users.name,
        image: users.image,
      })
      .from(bandJoinRequests)
      .innerJoin(bands, eq(bands.id, bandJoinRequests.bandId))
      .innerJoin(
        bandMembers,
        and(
          eq(bandMembers.bandId, bandJoinRequests.bandId),
          eq(bandMembers.userId, userId),
          isNull(bandMembers.leftAt),
          inArray(bandMembers.role, ["leader", "co_leader"]),
        ),
      )
      .innerJoin(users, eq(users.id, bandJoinRequests.userId))
      .leftJoin(userProfiles, eq(userProfiles.userId, bandJoinRequests.userId))
      .where(and(eq(bandJoinRequests.status, "pending"), eq(bands.status, "approved")))
      .orderBy(asc(bandJoinRequests.createdAt)),
  ]);
  return {
    invitations: invitations.map((i) => ({ ...i, createdAt: i.createdAt.toISOString() })),
    myRequests: myRequests.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    requestsToDecide: toDecide.map((r) => ({
      id: r.id,
      userId: r.userId,
      displayName: r.displayName ?? r.name,
      avatarUrl: r.avatarUrl ?? r.image,
      primaryRole: r.primaryRole,
      desiredRole: r.desiredRole,
      message: r.message,
      createdAt: r.createdAt.toISOString(),
      bandId: r.bandId,
      bandName: r.bandName,
      bandSlug: r.bandSlug,
      accentColor: r.accentColor,
    })),
    total: invitations.length + toDecide.length,
  };
}
export type BandInbox = Awaited<ReturnType<typeof listMyBandInbox>>;

export async function listBandsAdmin(db: DB, actor: Actor, filter: { status?: BandStatus; q?: string } = {}) {
  assertCan(actor, "bands.manage");
  const creator = alias(userProfiles, "creator_profile");
  const conditions = [];
  if (filter.status) conditions.push(eq(bands.status, filter.status));
  if (filter.q?.trim()) conditions.push(ilike(bands.name, `%${filter.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
  const rows = await db
    .select({
      band: bands,
      creatorName: creator.displayName,
      memberCount: sql<number>`(SELECT count(*)::int FROM band_members bm WHERE bm.band_id = "bands"."id" AND bm.left_at IS NULL)`,
      bookingCount: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.band_id = "bands"."id")`,
      upcomingBookings: sql<number>`(SELECT count(*)::int FROM bookings b WHERE b.band_id = "bands"."id" AND b.status IN ('pending','confirmed') AND b.ends_at > now())`,
      attendedSessions: sql<number>`(SELECT count(*)::int FROM band_activities ba WHERE ba.band_id = "bands"."id" AND ba.revoked_at IS NULL)`,
      pendingRequests: sql<number>`(SELECT count(*)::int FROM band_join_requests r WHERE r.band_id = "bands"."id" AND r.status = 'pending')`,
    })
    .from(bands)
    .leftJoin(creator, eq(creator.userId, bands.createdBy))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(sql`CASE ${bands.status} WHEN 'pending' THEN 0 WHEN 'suspended' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END`, desc(bands.createdAt))
    .limit(500);
  const members = await membersOf(db, rows.map((r) => r.band.id));
  return rows.map((r) => {
    const list = members.get(r.band.id) ?? [];
    return {
      id: r.band.id,
      slug: r.band.slug,
      name: r.band.name,
      primaryGenre: r.band.primaryGenre,
      description: r.band.description,
      accentColor: r.band.accentColor,
      logoUrl: r.band.logoUrl,
      status: r.band.status as BandStatus,
      decisionReason: r.band.decisionReason,
      createdAt: r.band.createdAt.toISOString(),
      createdByName: r.creatorName,
      memberCount: r.memberCount,
      leaders: list.filter((m) => m.role === "leader").map((m) => ({ userId: m.userId, displayName: m.displayName, avatarUrl: m.avatarUrl })),
      members: list,
      bookingCount: r.bookingCount,
      upcomingBookings: r.upcomingBookings,
      attendedSessions: r.attendedSessions,
      pendingRequests: r.pendingRequests,
    };
  });
}
export type AdminBand = Awaited<ReturnType<typeof listBandsAdmin>>[number];

/** Admin detail by id (works for any status, including archived bands with no members). */
export async function getBandAdmin(db: DB, actor: Actor, bandId: string) {
  assertCan(actor, "bands.manage");
  if (!isUuid(bandId)) throw notFound("Band");
  const [band] = await db.select({ slug: bands.slug }).from(bands).where(eq(bands.id, bandId));
  if (!band) throw notFound("Band");
  return getBandBySlug(db, actor, band.slug);
}

/** Complete booking record of a band — current members and admins only. */
export async function getBandBookingHistory(db: DB, viewer: Actor, bandId: string) {
  assertActiveMember(viewer);
  if (!isUuid(bandId)) throw notFound("Band");
  const [band] = await db.select({ id: bands.id }).from(bands).where(eq(bands.id, bandId));
  if (!band) throw notFound("Band");
  const mine = await activeMembership(db, bandId, viewer.userId);
  if (!mine && !can(viewer, "bands.manage") && !can(viewer, "bookings.manage")) {
    throw forbidden("Only band members can see the band's booking history.");
  }
  const rows = await db
    .select({
      id: bookings.id,
      title: bookings.title,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      status: bookings.status,
      purpose: bookings.purpose,
      requestedBy: bookings.requestedBy,
      requestedByName: userProfiles.displayName,
      attended: sql<number>`(SELECT count(*)::int FROM booking_attendance a WHERE a.booking_id = "bookings"."id")`,
    })
    .from(bookings)
    .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
    .where(eq(bookings.bandId, bandId))
    .orderBy(desc(bookings.startsAt))
    .limit(200);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    status: r.status,
    purpose: r.purpose,
    requestedBy: r.requestedBy,
    requestedByName: r.requestedByName,
    attended: r.attended,
  }));
}

/** Active club members a leader could invite: not in the band, not already invited, not suspended. */
export async function searchInvitableMembers(db: DB, actor: Actor, bandId: string, q: string, opts: { admin?: boolean } = {}) {
  assertActiveMember(actor);
  if (!isUuid(bandId)) throw notFound("Band");
  await assertManager(db, actor, bandId, { allowAdmin: opts.admin ?? true });
  const term = q.trim().slice(0, 60);
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db
    .select({
      userId: userProfiles.userId,
      displayName: userProfiles.displayName,
      fullName: userProfiles.fullName,
      avatarUrl: userProfiles.avatarUrl,
      image: users.image,
      primaryRole: userProfiles.primaryRole,
      academicYear: userProfiles.academicYear,
      hasPendingRequest: sql<boolean>`EXISTS (SELECT 1 FROM band_join_requests r WHERE r.band_id = ${bandId} AND r.user_id = "user_profiles"."user_id" AND r.status = 'pending')`,
    })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, userProfiles.userId))
    .where(
      and(
        eq(clubMemberships.status, "active"),
        ne(userProfiles.userId, actor.userId),
        term ? or(ilike(userProfiles.displayName, like), ilike(userProfiles.fullName, like)) : undefined,
        sql`NOT EXISTS (SELECT 1 FROM band_members bm WHERE bm.band_id = ${bandId} AND bm.user_id = ${userProfiles.userId} AND bm.left_at IS NULL)`,
        sql`NOT EXISTS (SELECT 1 FROM band_invitations bi WHERE bi.band_id = ${bandId} AND bi.invitee_id = "user_profiles"."user_id" AND bi.status = 'pending')`,
        sql`NOT EXISTS (SELECT 1 FROM moderation_actions ma WHERE ma.user_id = "user_profiles"."user_id" AND ma.type = 'suspension' AND ma.reversed_at IS NULL AND ma.starts_at <= now() AND (ma.ends_at IS NULL OR ma.ends_at > now()))`,
      ),
    )
    .orderBy(sql`lower(${userProfiles.displayName})`)
    .limit(12);
  return rows.map((r) => ({
    userId: r.userId,
    displayName: r.displayName,
    fullName: r.fullName,
    avatarUrl: r.avatarUrl ?? r.image,
    primaryRole: r.primaryRole,
    academicYear: r.academicYear,
    hasPendingRequest: r.hasPendingRequest,
  }));
}

/** Active club members that can be picked as founders when creating a band. */
export async function searchFounderCandidates(db: DB, actor: Actor, q: string) {
  assertActiveMember(actor);
  const term = q.trim().slice(0, 60);
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await db
    .select({
      userId: userProfiles.userId,
      displayName: userProfiles.displayName,
      avatarUrl: userProfiles.avatarUrl,
      image: users.image,
      primaryRole: userProfiles.primaryRole,
    })
    .from(userProfiles)
    .innerJoin(users, eq(users.id, userProfiles.userId))
    .innerJoin(clubMemberships, eq(clubMemberships.userId, userProfiles.userId))
    .where(
      and(
        eq(clubMemberships.status, "active"),
        ne(userProfiles.userId, actor.userId),
        term ? or(ilike(userProfiles.displayName, like), ilike(userProfiles.fullName, like)) : undefined,
        sql`NOT EXISTS (SELECT 1 FROM moderation_actions ma WHERE ma.user_id = "user_profiles"."user_id" AND ma.type = 'suspension' AND ma.reversed_at IS NULL AND ma.starts_at <= now() AND (ma.ends_at IS NULL OR ma.ends_at > now()))`,
      ),
    )
    .orderBy(sql`lower(${userProfiles.displayName})`)
    .limit(12);
  return rows.map((r) => ({
    userId: r.userId,
    displayName: r.displayName,
    avatarUrl: r.avatarUrl ?? r.image,
    primaryRole: r.primaryRole,
  }));
}
