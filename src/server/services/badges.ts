import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import { clubBadges, clubMemberships, memberBadges, userProfiles, users } from "@/db/schema";
import type { BadgeIconKey, BadgeToneKey } from "@/lib/badges";
import { slugify } from "@/lib/utils";
import { assignBadgeSchema, createBadgeSchema, updateBadgeSchema } from "@/lib/validation/badges";
import { assertCan, type Actor } from "../actor";
import { audit } from "../audit";
import { conflict, invalid, notFound, pgCode } from "../errors";
import { notify } from "../notify";

export type ClubBadge = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: BadgeIconKey;
  tone: BadgeToneKey;
  sortOrder: number;
  isActive: boolean;
};

export type MemberBadge = ClubBadge & {
  note: string | null;
  assignedAt: Date;
};

export type BadgeHolder = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  entryYear: number | null;
  note: string | null;
  assignedAt: Date;
};

export type BadgeWithHolders = ClubBadge & {
  holders: BadgeHolder[];
};

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message?: string }> } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid(r.error.issues[0]?.message ?? "Invalid input.");
  return r.data;
}

/** Batch-load active club badges for many users, ordered by sortOrder then name. */
export async function badgesForUsers(db: Executor, userIds: string[]): Promise<Record<string, MemberBadge[]>> {
  const out: Record<string, MemberBadge[]> = {};
  for (const id of userIds) out[id] = [];
  if (userIds.length === 0) return out;
  try {
    const rows = await db
      .select({
        userId: memberBadges.userId,
        id: clubBadges.id,
        name: clubBadges.name,
        slug: clubBadges.slug,
        description: clubBadges.description,
        icon: clubBadges.icon,
        tone: clubBadges.tone,
        sortOrder: clubBadges.sortOrder,
        isActive: clubBadges.isActive,
        note: memberBadges.note,
        assignedAt: memberBadges.assignedAt,
      })
      .from(memberBadges)
      .innerJoin(clubBadges, eq(clubBadges.id, memberBadges.badgeId))
      .where(and(inArray(memberBadges.userId, userIds), eq(clubBadges.isActive, true)))
      .orderBy(asc(clubBadges.sortOrder), asc(clubBadges.name));
    for (const r of rows) {
      const { userId, ...b } = r;
      (out[userId] ??= []).push({
        ...b,
        icon: b.icon as BadgeIconKey,
        tone: b.tone as BadgeToneKey,
      });
    }
    return out;
  } catch (err) {
    if (pgCode(err) === "42P01") return out;
    throw err;
  }
}

export async function listBadges(db: Executor, opts: { includeInactive?: boolean } = {}): Promise<ClubBadge[]> {
  try {
    const rows = await db
      .select({
        id: clubBadges.id,
        name: clubBadges.name,
        slug: clubBadges.slug,
        description: clubBadges.description,
        icon: clubBadges.icon,
        tone: clubBadges.tone,
        sortOrder: clubBadges.sortOrder,
        isActive: clubBadges.isActive,
      })
      .from(clubBadges)
      .where(opts.includeInactive ? undefined : eq(clubBadges.isActive, true))
      .orderBy(asc(clubBadges.sortOrder), asc(clubBadges.name));
    return rows.map((r) => ({ ...r, icon: r.icon as BadgeIconKey, tone: r.tone as BadgeToneKey }));
  } catch (err) {
    if (pgCode(err) === "42P01") return [];
    throw err;
  }
}

export async function listBadgesWithHolders(db: DB, actor: Actor): Promise<BadgeWithHolders[]> {
  assertCan(actor, "members.view");
  const badges = await listBadges(db, { includeInactive: true });
  if (badges.length === 0) return [];
  const holders = await db
    .select({
      badgeId: memberBadges.badgeId,
      userId: users.id,
      name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      email: users.email,
      image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
      entryYear: userProfiles.entryYear,
      note: memberBadges.note,
      assignedAt: memberBadges.assignedAt,
    })
    .from(memberBadges)
    .innerJoin(users, eq(users.id, memberBadges.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(eq(clubMemberships.status, "active"))
    .orderBy(asc(memberBadges.assignedAt));
  const byBadge = new Map<string, BadgeHolder[]>();
  for (const h of holders) {
    const { badgeId, ...rest } = h;
    const list = byBadge.get(badgeId) ?? [];
    list.push(rest);
    byBadge.set(badgeId, list);
  }
  return badges.map((b) => ({ ...b, holders: byBadge.get(b.id) ?? [] }));
}

export async function createBadge(db: DB, actor: Actor, input: unknown): Promise<ClubBadge> {
  assertCan(actor, "badges.manage");
  const data = parse(createBadgeSchema, input);
  const baseSlug = slugify(data.name) || "badge";

  return db.transaction(async (tx) => {
    const [dup] = await tx
      .select({ id: clubBadges.id })
      .from(clubBadges)
      .where(sql`lower(${clubBadges.name}) = lower(${data.name})`);
    if (dup) throw conflict("A badge with this name already exists.");

    let slug = baseSlug;
    for (let i = 2; i < 20; i++) {
      const [exists] = await tx.select({ id: clubBadges.id }).from(clubBadges).where(eq(clubBadges.slug, slug));
      if (!exists) break;
      slug = `${baseSlug}-${i}`;
    }

    const [created] = await tx
      .insert(clubBadges)
      .values({
        name: data.name,
        slug,
        description: data.description || null,
        icon: data.icon,
        tone: data.tone,
        sortOrder: data.sortOrder,
        createdBy: actor.userId,
      })
      .returning();

    await audit(tx, {
      actorId: actor.userId,
      action: "badge.created",
      entityType: "club_badge",
      entityId: created!.id,
      metadata: { name: data.name, icon: data.icon, tone: data.tone },
    });

    return {
      id: created!.id,
      name: created!.name,
      slug: created!.slug,
      description: created!.description,
      icon: created!.icon as BadgeIconKey,
      tone: created!.tone as BadgeToneKey,
      sortOrder: created!.sortOrder,
      isActive: created!.isActive,
    };
  });
}

export async function updateBadge(db: DB, actor: Actor, badgeId: string, input: unknown): Promise<ClubBadge> {
  assertCan(actor, "badges.manage");
  const data = parse(updateBadgeSchema, input);

  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(clubBadges).where(eq(clubBadges.id, badgeId));
    if (!existing) throw notFound("Badge");

    if (data.name && data.name.toLowerCase() !== existing.name.toLowerCase()) {
      const [dup] = await tx
        .select({ id: clubBadges.id })
        .from(clubBadges)
        .where(sql`lower(${clubBadges.name}) = lower(${data.name})`);
      if (dup) throw conflict("Another badge already uses that name.");
    }

    const [updated] = await tx
      .update(clubBadges)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        ...(data.icon !== undefined ? { icon: data.icon } : {}),
        ...(data.tone !== undefined ? { tone: data.tone } : {}),
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      })
      .where(eq(clubBadges.id, badgeId))
      .returning();

    await audit(tx, {
      actorId: actor.userId,
      action: "badge.updated",
      entityType: "club_badge",
      entityId: badgeId,
      metadata: { name: updated!.name, isActive: updated!.isActive },
    });

    return {
      id: updated!.id,
      name: updated!.name,
      slug: updated!.slug,
      description: updated!.description,
      icon: updated!.icon as BadgeIconKey,
      tone: updated!.tone as BadgeToneKey,
      sortOrder: updated!.sortOrder,
      isActive: updated!.isActive,
    };
  });
}

export async function deleteBadge(db: DB, actor: Actor, badgeId: string) {
  assertCan(actor, "badges.manage");
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(clubBadges).where(eq(clubBadges.id, badgeId));
    if (!existing) throw notFound("Badge");
    await tx.delete(clubBadges).where(eq(clubBadges.id, badgeId));
    await audit(tx, {
      actorId: actor.userId,
      action: "badge.deleted",
      entityType: "club_badge",
      entityId: badgeId,
      metadata: { name: existing.name },
    });
  });
}

export async function assignBadge(db: DB, actor: Actor, input: unknown) {
  assertCan(actor, "badges.manage");
  const data = parse(assignBadgeSchema, input);

  return db.transaction(async (tx) => {
    const [badge] = await tx.select().from(clubBadges).where(eq(clubBadges.id, data.badgeId));
    if (!badge || !badge.isActive) throw notFound("Badge");

    const [member] = await tx
      .select({ userId: users.id, name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`, status: clubMemberships.status })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
      .where(eq(users.id, data.userId));
    if (!member) throw notFound("Member");
    if (member.status !== "active") throw conflict("Badges can only be assigned to active members.");

    const note = data.note || null;
    await tx
      .insert(memberBadges)
      .values({ userId: data.userId, badgeId: data.badgeId, assignedBy: actor.userId, note })
      .onConflictDoUpdate({
        target: [memberBadges.userId, memberBadges.badgeId],
        set: { assignedBy: actor.userId, note, assignedAt: new Date() },
      });

    await audit(tx, {
      actorId: actor.userId,
      action: "member.badge_assigned",
      entityType: "user",
      entityId: data.userId,
      metadata: { badgeId: badge.id, badgeName: badge.name, note },
    });

    if (data.userId !== actor.userId) {
      await notify(tx, {
        userIds: [data.userId],
        category: "membership",
        title: `Badge awarded: ${badge.name}`,
        body: note ? `${badge.name} (${note}) now appears on your Dhwani profile.` : `${badge.name} now appears on your Dhwani profile.`,
        href: "/profile",
        dedupeKey: `badge-assigned:${data.userId}:${badge.id}:${Date.now()}`,
      });
    }

    return { badgeName: badge.name, memberName: member.name };
  });
}

export async function revokeBadge(db: DB, actor: Actor, userId: string, badgeId: string) {
  assertCan(actor, "badges.manage");
  return db.transaction(async (tx) => {
    const [badge] = await tx.select().from(clubBadges).where(eq(clubBadges.id, badgeId));
    if (!badge) throw notFound("Badge");
    const removed = await tx
      .delete(memberBadges)
      .where(and(eq(memberBadges.userId, userId), eq(memberBadges.badgeId, badgeId)))
      .returning({ userId: memberBadges.userId });
    if (removed.length === 0) throw notFound("Badge assignment");

    await audit(tx, {
      actorId: actor.userId,
      action: "member.badge_revoked",
      entityType: "user",
      entityId: userId,
      metadata: { badgeId: badge.id, badgeName: badge.name },
    });
  });
}
