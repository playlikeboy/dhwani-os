import { aliasedTable, and, asc, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db as rootDb, type Executor } from "@/db";
import {
  clubKeys,
  clubMemberships,
  keyDisputes,
  keyHandoverConfirmations,
  keyMovements,
  userProfiles,
  users,
} from "@/db/schema";
import { slugify } from "@/lib/utils";
import {
  adminCorrectSchema,
  adminKeyNoteSchema,
  adminMissingSchema,
  adminOfflineHandoverSchema,
  adminRecoveredSchema,
  claimKeysSchema,
  createKeySchema,
  disputeHandoverSchema,
  resolveDisputeSchema,
  respondHandoverSchema,
  transferKeysSchema,
} from "@/lib/validation/keys";
import { type Actor, assertActiveMember, assertCan } from "../actor";
import { audit } from "../audit";
import { AppError, conflict, invalid, notFound } from "../errors";
import { notify, usersWithPermission } from "../notify";

/* ───────────────────────────── Types ───────────────────────────── */

export type KeyPerson = { id: string; name: string; image: string | null };
export type ConfirmationState = "self_reported" | "awaiting" | "confirmed" | "disputed" | "superseded" | "admin_recorded";

export type KeyMovementView = {
  id: string;
  type: (typeof keyMovements.$inferSelect)["type"];
  from: KeyPerson | null;
  to: KeyPerson | null;
  recordedBy: KeyPerson;
  statusAfter: "with_member" | "unknown" | "missing";
  note: string | null;
  occurredAt: Date;
  confirmation: ConfirmationState;
  respondedAt: Date | null;
  responseNote: string | null;
  disputeReason: string | null;
  correctsMovementId: string | null;
};

export type KeyStatusView = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isPrimary: boolean;
  status: "with_member" | "unknown" | "missing";
  holder: KeyPerson | null;
  holderSince: Date | null;
  version: number;
  latest: KeyMovementView | null;
  /** Holder before the current one (from the latest handover chain). */
  previousHolder: KeyPerson | null;
  openDisputes: number;
};

/* ───────────────────────────── Helpers ───────────────────────────── */

const MANAGERS_ONLY = "Only key managers can do that.";

async function personMap(db: Executor, ids: Array<string | null | undefined>): Promise<Map<string, KeyPerson>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name, image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`, displayName: userProfiles.displayName })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, { id: r.id, name: r.displayName || r.name, image: r.image }]));
}

/** Lock the key row for the rest of the transaction; optionally reject stale screens. */
async function lockKey(tx: Executor, keyId: string, expectedVersion?: number) {
  const [key] = await tx.select().from(clubKeys).where(eq(clubKeys.id, keyId)).for("update");
  if (!key || !key.isActive) throw notFound("Key");
  if (expectedVersion !== undefined && expectedVersion !== key.version) {
    throw conflict("Someone updated these keys a moment ago. Refresh to see the latest status.");
  }
  return key;
}

async function assertActiveRecipient(tx: Executor, userId: string) {
  const [m] = await tx
    .select({ status: clubMemberships.status })
    .from(clubMemberships)
    .where(eq(clubMemberships.userId, userId));
  if (!m || m.status !== "active") throw invalid("Keys can only be handed to an active Dhwani member.");
}

/** Any older awaiting confirmations for this key are now moot. */
async function supersedePending(tx: Executor, keyId: string) {
  await tx.execute(sql`
    UPDATE key_handover_confirmations c SET state = 'superseded', responded_at = now()
    FROM key_movements m
    WHERE m.id = c.movement_id AND m.key_id = ${keyId} AND c.state = 'awaiting'
  `);
}

type MoveInput = {
  key: typeof clubKeys.$inferSelect;
  type: (typeof keyMovements.$inferInsert)["type"];
  fromUserId: string | null;
  toUserId: string | null;
  statusAfter: "with_member" | "unknown" | "missing";
  recordedBy: string;
  note?: string | null;
  occurredAt?: Date;
  correctsMovementId?: string | null;
  /** Recipient must confirm (handover recorded by someone else). */
  needsConfirmation?: boolean;
  /** Whether this movement changes the current holder/status (notes don't). */
  changesHolder?: boolean;
};

async function recordMovement(tx: Executor, m: MoveInput) {
  const changes = m.changesHolder ?? true;
  if (changes) await supersedePending(tx, m.key.id);
  const [movement] = await tx
    .insert(keyMovements)
    .values({
      keyId: m.key.id,
      type: m.type,
      fromUserId: m.fromUserId,
      toUserId: m.toUserId,
      recordedBy: m.recordedBy,
      statusAfter: m.statusAfter,
      note: m.note ?? null,
      occurredAt: m.occurredAt ?? new Date(),
      correctsMovementId: m.correctsMovementId ?? null,
    })
    .returning();
  if (!movement) throw new AppError("INTERNAL", "Could not record key movement");
  if (m.needsConfirmation && m.toUserId) {
    await tx.insert(keyHandoverConfirmations).values({ movementId: movement.id, recipientId: m.toUserId });
  }
  const holderChanged = changes && m.toUserId !== m.key.currentHolderId;
  await tx
    .update(clubKeys)
    .set({
      ...(changes
        ? {
            status: m.statusAfter,
            currentHolderId: m.statusAfter === "with_member" ? m.toUserId : null,
            holderSince:
              m.statusAfter === "with_member"
                ? holderChanged || m.key.status !== "with_member"
                  ? movement.occurredAt
                  : m.key.holderSince
                : movement.occurredAt,
            lastMovementId: movement.id,
          }
        : {}),
      version: sql`${clubKeys.version} + 1`,
      updatedAt: new Date(),
    })
    .where(eq(clubKeys.id, m.key.id));
  await audit(tx, {
    actorId: m.recordedBy,
    action: `key.${m.type}`,
    entityType: "club_key",
    entityId: m.key.id,
    metadata: {
      movementId: movement.id,
      from: m.fromUserId,
      to: m.toUserId,
      statusBefore: m.key.status,
      statusAfter: changes ? m.statusAfter : m.key.status,
      note: m.note ?? null,
      correctsMovementId: m.correctsMovementId ?? null,
    },
  });
  return movement;
}

/* ───────────────────────────── Reads ───────────────────────────── */

export async function getPrimaryKeyId(db: Executor = rootDb): Promise<string | null> {
  const [k] = await db
    .select({ id: clubKeys.id })
    .from(clubKeys)
    .where(eq(clubKeys.isActive, true))
    .orderBy(desc(clubKeys.isPrimary), asc(clubKeys.createdAt))
    .limit(1);
  return k?.id ?? null;
}

export async function listKeys(db: Executor = rootDb): Promise<KeyStatusView[]> {
  const keys = await db
    .select()
    .from(clubKeys)
    .where(eq(clubKeys.isActive, true))
    .orderBy(desc(clubKeys.isPrimary), asc(clubKeys.createdAt));
  return Promise.all(keys.map((k) => buildStatus(db, k)));
}

export async function getKeyStatus(db: Executor, keyIdOrSlug?: string): Promise<KeyStatusView | null> {
  const id = keyIdOrSlug ?? (await getPrimaryKeyId(db));
  if (!id) return null;
  const isUuid = /^[0-9a-f-]{36}$/i.test(id);
  const [k] = await db
    .select()
    .from(clubKeys)
    .where(and(eq(clubKeys.isActive, true), isUuid ? eq(clubKeys.id, id) : eq(clubKeys.slug, id)));
  return k ? buildStatus(db, k) : null;
}

async function buildStatus(db: Executor, k: typeof clubKeys.$inferSelect): Promise<KeyStatusView> {
  const { items } = await listMovements(db, k.id, { limit: 6 });
  const latest = items.find((m) => m.type !== "admin_note") ?? null;
  const previous =
    items.find((m) => m.type !== "admin_note" && m.to && k.currentHolderId && m.to.id !== k.currentHolderId)?.to ??
    (latest?.from && latest.from.id !== k.currentHolderId ? latest.from : null);
  const holder = k.currentHolderId ? ((await personMap(db, [k.currentHolderId])).get(k.currentHolderId) ?? null) : null;
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(keyDisputes)
    .innerJoin(keyMovements, eq(keyMovements.id, keyDisputes.movementId))
    .where(and(eq(keyMovements.keyId, k.id), eq(keyDisputes.status, "open")));
  return {
    id: k.id,
    name: k.name,
    slug: k.slug,
    description: k.description,
    isPrimary: k.isPrimary,
    status: k.status,
    holder,
    holderSince: k.holderSince,
    version: k.version,
    latest,
    previousHolder: previous ?? null,
    openDisputes: n,
  };
}

/** Newest first, keyset-paginated by (occurred_at, id). */
export async function listMovements(
  db: Executor,
  keyId: string | "all",
  opts: { limit?: number; before?: { at: Date; id: string } } = {},
): Promise<{ items: KeyMovementView[]; next: { at: Date; id: string } | null }> {
  const limit = Math.min(opts.limit ?? 20, 100);
  const conf = keyHandoverConfirmations;
  const rows = await db
    .select({
      m: keyMovements,
      state: conf.state,
      respondedAt: conf.respondedAt,
      responseNote: conf.responseNote,
      disputeReason: sql<string | null>`(SELECT d.reason FROM key_disputes d WHERE d.movement_id = ${keyMovements.id} ORDER BY d.created_at DESC LIMIT 1)`,
    })
    .from(keyMovements)
    .leftJoin(conf, eq(conf.movementId, keyMovements.id))
    .where(
      and(
        keyId === "all" ? undefined : eq(keyMovements.keyId, keyId),
        opts.before
          ? or(
              lt(keyMovements.occurredAt, opts.before.at),
              and(eq(keyMovements.occurredAt, opts.before.at), lt(keyMovements.id, opts.before.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(keyMovements.occurredAt), desc(keyMovements.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const people = await personMap(
    db,
    page.flatMap((r) => [r.m.fromUserId, r.m.toUserId, r.m.recordedBy]),
  );
  const items: KeyMovementView[] = page.map((r) => {
    const m = r.m;
    let confirmation: ConfirmationState;
    if (r.state) confirmation = r.state === "awaiting" ? "awaiting" : r.state;
    else if (m.type === "self_assigned" || (m.toUserId && m.toUserId === m.recordedBy)) confirmation = "self_reported";
    else confirmation = "admin_recorded";
    return {
      id: m.id,
      type: m.type,
      from: m.fromUserId ? (people.get(m.fromUserId) ?? null) : null,
      to: m.toUserId ? (people.get(m.toUserId) ?? null) : null,
      recordedBy: people.get(m.recordedBy) ?? { id: m.recordedBy, name: "Unknown", image: null },
      statusAfter: m.statusAfter,
      note: m.note,
      occurredAt: m.occurredAt,
      confirmation,
      respondedAt: r.respondedAt,
      responseNote: r.responseNote,
      disputeReason: r.disputeReason,
      correctsMovementId: m.correctsMovementId,
    };
  });
  const last = page.at(-1);
  return { items, next: rows.length > limit && last ? { at: last.m.occurredAt, id: last.m.id } : null };
}

/** Handovers the given member still has to confirm or dispute. */
export async function pendingConfirmationsFor(db: Executor, userId: string) {
  const rows = await db
    .select({ movementId: conf.movementId })
    .from(conf)
    .where(and(eq(conf.recipientId, userId), eq(conf.state, "awaiting")));
  if (rows.length === 0) return [];
  const all = await Promise.all(
    rows.map(async (r) => {
      const [m] = await db.select().from(keyMovements).where(eq(keyMovements.id, r.movementId));
      return m;
    }),
  );
  const people = await personMap(db, all.flatMap((m) => [m?.fromUserId, m?.recordedBy]));
  const keyNames = new Map(
    (await db.select({ id: clubKeys.id, name: clubKeys.name }).from(clubKeys)).map((k) => [k.id, k.name]),
  );
  return all
    .filter((m): m is NonNullable<typeof m> => Boolean(m))
    .map((m) => ({
      movementId: m.id,
      keyId: m.keyId,
      keyName: keyNames.get(m.keyId) ?? "Keys",
      from: m.fromUserId ? (people.get(m.fromUserId) ?? null) : null,
      recordedBy: people.get(m.recordedBy)!,
      note: m.note,
      occurredAt: m.occurredAt,
    }));
}
const conf = keyHandoverConfirmations;

/** Admin queue: awaiting confirmations (oldest first) + open disputes. */
export async function keyAdminQueues(db: Executor) {
  const recipient = aliasedTable(users, "recipient");
  const awaiting = await db
    .select({
      movementId: conf.movementId,
      recipientId: conf.recipientId,
      recipientName: recipient.name,
      createdAt: conf.createdAt,
      keyName: clubKeys.name,
    })
    .from(conf)
    .innerJoin(keyMovements, eq(keyMovements.id, conf.movementId))
    .innerJoin(clubKeys, eq(clubKeys.id, keyMovements.keyId))
    .innerJoin(recipient, eq(recipient.id, conf.recipientId))
    .where(eq(conf.state, "awaiting"))
    .orderBy(asc(conf.createdAt));
  const raiser = aliasedTable(users, "raiser");
  const disputes = await db
    .select({
      id: keyDisputes.id,
      movementId: keyDisputes.movementId,
      reason: keyDisputes.reason,
      status: keyDisputes.status,
      createdAt: keyDisputes.createdAt,
      raisedByName: raiser.name,
      keyId: keyMovements.keyId,
      keyName: clubKeys.name,
      resolutionNote: keyDisputes.resolutionNote,
      resolvedAt: keyDisputes.resolvedAt,
    })
    .from(keyDisputes)
    .innerJoin(keyMovements, eq(keyMovements.id, keyDisputes.movementId))
    .innerJoin(clubKeys, eq(clubKeys.id, keyMovements.keyId))
    .innerJoin(raiser, eq(raiser.id, keyDisputes.raisedBy))
    .orderBy(desc(sql`${keyDisputes.status} = 'open'`), desc(keyDisputes.createdAt))
    .limit(50);
  return { awaiting, disputes };
}

/* ─────────────────────────── Member actions ─────────────────────────── */

/** "I have the keys": the signed-in member records themselves as holder. */
export async function claimKeys(db: Executor, actor: Actor, raw: unknown) {
  assertActiveMember(actor);
  const input = claimKeysSchema.parse(raw);
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId, input.expectedVersion);
    if (key.status === "with_member" && key.currentHolderId === actor.userId) {
      throw conflict("You're already recorded as holding these keys.");
    }
    const previous = key.currentHolderId;
    const movement = await recordMovement(tx, {
      key,
      type: "self_assigned",
      fromUserId: previous,
      toUserId: actor.userId,
      statusAfter: "with_member",
      recordedBy: actor.userId,
      note: input.note,
    });
    if (previous) {
      await notify(tx, {
        userIds: [previous],
        category: "key",
        critical: true,
        title: `${actor.displayName} now has the ${key.name.toLowerCase()}`,
        body: "They recorded that the keys are with them. If that's wrong, open key history and tell an admin.",
        href: "/keys",
        dedupeKey: `key-move:${movement.id}`,
      });
    }
    if (key.status === "missing") {
      await notifyAllMembers(tx, {
        title: `${key.name} found`,
        body: `${actor.displayName} reported having the keys.`,
        dedupeKey: `key-move:${movement.id}`,
        exceptUserId: actor.userId,
      });
    }
    return { movementId: movement.id };
  });
}

/** Record that the keys were handed to another member. Recipient must confirm. */
export async function transferKeys(db: Executor, actor: Actor, raw: unknown) {
  assertActiveMember(actor);
  const input = transferKeysSchema.parse(raw);
  if (input.toUserId === actor.userId) return claimKeys(db, actor, { keyId: input.keyId, note: input.note, expectedVersion: input.expectedVersion });
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId, input.expectedVersion);
    await assertActiveRecipient(tx, input.toUserId);
    if (key.status === "with_member" && key.currentHolderId === input.toUserId) {
      throw conflict("That member is already recorded as holding these keys.");
    }
    const previous = key.currentHolderId;
    const movement = await recordMovement(tx, {
      key,
      type: "handover",
      fromUserId: previous,
      toUserId: input.toUserId,
      statusAfter: "with_member",
      recordedBy: actor.userId,
      note: input.note,
      needsConfirmation: true,
    });
    const people = await personMap(tx, [previous, input.toUserId]);
    const fromName = previous ? (previous === actor.userId ? "you" : (people.get(previous)?.name ?? "someone")) : "nobody on record";
    await notify(tx, {
      userIds: [input.toUserId],
      category: "key",
      critical: true,
      title: `Did you receive the ${key.name.toLowerCase()}?`,
      body: `${actor.displayName} recorded a handover to you. Please confirm or dispute it.`,
      href: `/keys?confirm=${movement.id}`,
      dedupeKey: `key-move:${movement.id}`,
      email: {
        eyebrow: "Key handover · confirm",
        body: `**${actor.displayName}** recorded that the **${key.name}** ${previous ? `were handed over from ${previous === actor.userId ? actor.displayName : (people.get(previous)?.name ?? "the previous holder")}` : "are"} now with **you**.\n\nPlease confirm you have them — or dispute the record if that isn't true.${input.note ? `\n\n> Note: ${input.note}` : ""}`,
        cta: { label: "Confirm or dispute", href: `/keys?confirm=${movement.id}` },
        tone: "important",
      },
    });
    if (previous && previous !== actor.userId) {
      await notify(tx, {
        userIds: [previous],
        category: "key",
        critical: true,
        title: `Handover recorded: ${key.name}`,
        body: `${actor.displayName} recorded the keys moving from ${fromName} to ${people.get(input.toUserId)?.name ?? "another member"}.`,
        href: "/keys",
        dedupeKey: `key-move:${movement.id}`,
      });
    }
    return { movementId: movement.id };
  });
}

async function loadConfirmation(tx: Executor, movementId: string, actor: Actor) {
  const [row] = await tx
    .select({ c: conf, m: keyMovements })
    .from(conf)
    .innerJoin(keyMovements, eq(keyMovements.id, conf.movementId))
    .where(eq(conf.movementId, movementId))
    .for("update", { of: conf });
  if (!row) throw notFound("Handover");
  if (row.c.recipientId !== actor.userId) throw new AppError("FORBIDDEN", "Only the recipient can respond to this handover.");
  if (row.c.state === "superseded") throw conflict("The keys have moved again since — this handover no longer needs a response.");
  if (row.c.state !== "awaiting") throw conflict(`You already ${row.c.state} this handover.`);
  return row;
}

export async function confirmHandover(db: Executor, actor: Actor, raw: unknown) {
  assertActiveMember(actor);
  const input = respondHandoverSchema.parse(raw);
  return db.transaction(async (tx) => {
    const { m } = await loadConfirmation(tx, input.movementId, actor);
    await tx
      .update(conf)
      .set({ state: "confirmed", respondedAt: new Date(), responseNote: input.note ?? null })
      .where(eq(conf.movementId, m.id));
    await tx.update(clubKeys).set({ version: sql`${clubKeys.version} + 1`, updatedAt: new Date() }).where(eq(clubKeys.id, m.keyId));
    await audit(tx, { actorId: actor.userId, action: "key.handover_confirmed", entityType: "club_key", entityId: m.keyId, metadata: { movementId: m.id } });
    await notify(tx, {
      userIds: [m.recordedBy, ...(m.fromUserId ? [m.fromUserId] : [])],
      category: "key",
      title: `${actor.displayName} confirmed they have the keys`,
      href: "/keys",
      dedupeKey: `key-confirm:${m.id}`,
      exceptUserId: actor.userId,
    });
    return { ok: true };
  });
}

export async function disputeHandover(db: Executor, actor: Actor, raw: unknown) {
  assertActiveMember(actor);
  const input = disputeHandoverSchema.parse(raw);
  return db.transaction(async (tx) => {
    const { m } = await loadConfirmation(tx, input.movementId, actor);
    await tx
      .update(conf)
      .set({ state: "disputed", respondedAt: new Date(), responseNote: input.reason })
      .where(eq(conf.movementId, m.id));
    const [d] = await tx
      .insert(keyDisputes)
      .values({ movementId: m.id, raisedBy: actor.userId, reason: input.reason })
      .returning({ id: keyDisputes.id });
    await tx.update(clubKeys).set({ version: sql`${clubKeys.version} + 1`, updatedAt: new Date() }).where(eq(clubKeys.id, m.keyId));
    await audit(tx, {
      actorId: actor.userId,
      action: "key.handover_disputed",
      entityType: "club_key",
      entityId: m.keyId,
      metadata: { movementId: m.id, disputeId: d?.id, reason: input.reason },
    });
    const managers = await usersWithPermission(tx, "keys.manage");
    await notify(tx, {
      userIds: [...managers, m.recordedBy],
      category: "key",
      critical: true,
      title: `${actor.displayName} disputed a key handover`,
      body: input.reason,
      href: "/admin/keys",
      dedupeKey: `key-dispute:${m.id}`,
      exceptUserId: actor.userId,
      email: { eyebrow: "Key dispute", tone: "urgent", cta: { label: "Review in admin", href: "/admin/keys" } },
    });
    return { disputeId: d?.id };
  });
}

/* ─────────────────────────── Admin actions ─────────────────────────── */

/** Set the true current holder (or "unknown"). Never edits history — appends a correction. */
export async function adminCorrectHolder(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = adminCorrectSchema.parse(raw);
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId);
    if (input.toUserId) await assertActiveRecipient(tx, input.toUserId);
    const movement = await recordMovement(tx, {
      key,
      type: "admin_correction",
      fromUserId: key.currentHolderId,
      toUserId: input.toUserId,
      statusAfter: input.toUserId ? "with_member" : "unknown",
      recordedBy: actor.userId,
      note: input.reason,
      correctsMovementId: input.correctsMovementId ?? key.lastMovementId,
    });
    const affected = [key.currentHolderId, input.toUserId].filter((x): x is string => Boolean(x));
    await notify(tx, {
      userIds: affected,
      category: "key",
      critical: true,
      title: `Key record corrected by ${actor.displayName}`,
      body: input.reason,
      href: "/keys",
      dedupeKey: `key-move:${movement.id}`,
      exceptUserId: actor.userId,
    });
    return { movementId: movement.id };
  });
}

/** A handover that happened offline / before the app; recorded by an admin, counts as verified. */
export async function adminOfflineHandover(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = adminOfflineHandoverSchema.parse(raw);
  if (input.occurredAt && input.occurredAt.getTime() > Date.now() + 120_000) throw invalid("Handover time can't be in the future.");
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId);
    await assertActiveRecipient(tx, input.toUserId);
    const movement = await recordMovement(tx, {
      key,
      type: "offline_handover",
      fromUserId: input.fromUserId,
      toUserId: input.toUserId,
      statusAfter: "with_member",
      recordedBy: actor.userId,
      note: input.note,
      occurredAt: input.occurredAt,
    });
    await notify(tx, {
      userIds: [input.toUserId],
      category: "key",
      critical: true,
      title: `${actor.displayName} recorded that you have the ${key.name.toLowerCase()}`,
      href: "/keys",
      dedupeKey: `key-move:${movement.id}`,
      exceptUserId: actor.userId,
    });
    return { movementId: movement.id };
  });
}

export async function adminMarkMissing(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = adminMissingSchema.parse(raw);
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId);
    if (key.status === "missing") throw conflict("These keys are already marked missing.");
    const movement = await recordMovement(tx, {
      key,
      type: "marked_missing",
      fromUserId: key.currentHolderId,
      toUserId: null,
      statusAfter: "missing",
      recordedBy: actor.userId,
      note: input.note,
    });
    await notifyAllMembers(tx, {
      title: `${key.name} reported missing`,
      body: `${input.note} — if you know where they are, tap “I have the keys” or tell an admin.`,
      dedupeKey: `key-move:${movement.id}`,
      exceptUserId: actor.userId,
      email: true,
    });
    return { movementId: movement.id };
  });
}

export async function adminMarkRecovered(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = adminRecoveredSchema.parse(raw);
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId);
    if (key.status !== "missing") throw conflict("These keys aren't marked missing.");
    if (input.toUserId) await assertActiveRecipient(tx, input.toUserId);
    const movement = await recordMovement(tx, {
      key,
      type: "recovered",
      fromUserId: null,
      toUserId: input.toUserId,
      statusAfter: input.toUserId ? "with_member" : "unknown",
      recordedBy: actor.userId,
      note: input.note,
    });
    await notifyAllMembers(tx, {
      title: `${key.name} recovered`,
      body: input.note ?? "The keys have been found.",
      dedupeKey: `key-move:${movement.id}`,
      exceptUserId: actor.userId,
    });
    return { movementId: movement.id };
  });
}

/** Admin note on the timeline. Doesn't change the holder. */
export async function adminAddKeyNote(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = adminKeyNoteSchema.parse(raw);
  return db.transaction(async (tx) => {
    const key = await lockKey(tx, input.keyId);
    const movement = await recordMovement(tx, {
      key,
      type: "admin_note",
      fromUserId: null,
      toUserId: key.currentHolderId,
      statusAfter: key.status,
      recordedBy: actor.userId,
      note: input.note,
      changesHolder: false,
    });
    return { movementId: movement.id };
  });
}

export async function resolveKeyDispute(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = resolveDisputeSchema.parse(raw);
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(keyDisputes).where(eq(keyDisputes.id, input.disputeId)).for("update");
    if (!d) throw notFound("Dispute");
    if (d.status === "resolved") throw conflict("This dispute is already resolved.");
    await tx
      .update(keyDisputes)
      .set({ status: "resolved", resolvedBy: actor.userId, resolvedAt: new Date(), resolutionNote: input.resolutionNote })
      .where(eq(keyDisputes.id, d.id));
    await audit(tx, {
      actorId: actor.userId,
      action: "key.dispute_resolved",
      entityType: "key_dispute",
      entityId: d.id,
      metadata: { resolutionNote: input.resolutionNote },
    });
    await notify(tx, {
      userIds: [d.raisedBy],
      category: "key",
      title: "Your key dispute was resolved",
      body: input.resolutionNote,
      href: "/keys",
      dedupeKey: `key-dispute-resolved:${d.id}`,
    });
    return { ok: true };
  });
}

export async function createClubKey(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "keys.manage");
  const input = createKeySchema.parse(raw);
  const base = slugify(input.name) || "key";
  return db.transaction(async (tx) => {
    let slug = base;
    for (let i = 2; ; i++) {
      const [exists] = await tx.select({ id: clubKeys.id }).from(clubKeys).where(eq(clubKeys.slug, slug));
      if (!exists) break;
      slug = `${base}-${i}`;
    }
    const [k] = await tx.insert(clubKeys).values({ name: input.name, slug, description: input.description ?? null }).returning();
    await audit(tx, { actorId: actor.userId, action: "key.created", entityType: "club_key", entityId: k?.id, metadata: { name: input.name } });
    return k!;
  });
}

/** CSV-ready rows of every movement (admin export). */
export async function exportMovements(db: Executor, actor: Actor) {
  assertCan(actor, "keys.manage");
  const rows: KeyMovementView[] = [];
  let before: { at: Date; id: string } | undefined;
  for (;;) {
    const page = await listMovements(db, "all", { limit: 100, before });
    rows.push(...page.items);
    if (!page.next) break;
    before = page.next;
  }
  const keyNames = new Map(
    (await db.select({ id: clubKeys.id, name: clubKeys.name }).from(clubKeys)).map((k) => [k.id, k.name]),
  );
  const keyOf = new Map(
    (await db.select({ id: keyMovements.id, keyId: keyMovements.keyId }).from(keyMovements)).map((r) => [r.id, r.keyId]),
  );
  return rows.map((r) => ({
    occurred_at: r.occurredAt.toISOString(),
    key: keyNames.get(keyOf.get(r.id) ?? "") ?? "",
    type: r.type,
    from: r.from?.name ?? "",
    to: r.to?.name ?? "",
    recorded_by: r.recordedBy.name,
    status_after: r.statusAfter,
    confirmation: r.confirmation,
    note: r.note ?? "",
    dispute: r.disputeReason ?? "",
  }));
}

async function notifyAllMembers(
  tx: Executor,
  n: { title: string; body?: string; dedupeKey: string; exceptUserId?: string; email?: true },
) {
  const members = await tx
    .select({ id: clubMemberships.userId })
    .from(clubMemberships)
    .where(eq(clubMemberships.status, "active"));
  await notify(tx, {
    userIds: members.map((m) => m.id),
    category: "key",
    title: n.title,
    body: n.body,
    href: "/keys",
    dedupeKey: n.dedupeKey,
    exceptUserId: n.exceptUserId,
    email: n.email,
  });
}

/** Lightweight data for the always-visible header chip. */
export type KeyChip = {
  keyId: string;
  keyName: string;
  status: "with_member" | "unknown" | "missing";
  holder: KeyPerson | null;
  holderSince: string | null;
  lastMoveAt: string | null;
  latestConfirmation: ConfirmationState | null;
  /** Handovers to the viewer that still need their confirmation. */
  awaitingMine: number;
  isMine: boolean;
};

export async function keyChipFor(db: Executor, userId: string): Promise<KeyChip | null> {
  const keyId = await getPrimaryKeyId(db);
  if (!keyId) return null;
  const [k] = await db.select().from(clubKeys).where(eq(clubKeys.id, keyId));
  if (!k) return null;
  const [holder, latest, mine] = await Promise.all([
    k.currentHolderId ? personMap(db, [k.currentHolderId]).then((m) => m.get(k.currentHolderId!) ?? null) : null,
    k.lastMovementId
      ? db
          .select({ at: keyMovements.occurredAt, type: keyMovements.type, rec: keyMovements.recordedBy, to: keyMovements.toUserId, state: conf.state })
          .from(keyMovements)
          .leftJoin(conf, eq(conf.movementId, keyMovements.id))
          .where(eq(keyMovements.id, k.lastMovementId))
          .then((r) => r[0] ?? null)
      : null,
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(conf)
      .where(and(eq(conf.recipientId, userId), eq(conf.state, "awaiting")))
      .then((r) => r[0]?.n ?? 0),
  ]);
  let latestConfirmation: ConfirmationState | null = null;
  if (latest) {
    if (latest.state) latestConfirmation = latest.state;
    else if (latest.type === "self_assigned" || (latest.to && latest.to === latest.rec)) latestConfirmation = "self_reported";
    else latestConfirmation = "admin_recorded";
  }
  return {
    keyId: k.id,
    keyName: k.name,
    status: k.status,
    holder,
    holderSince: k.holderSince?.toISOString() ?? null,
    lastMoveAt: latest?.at.toISOString() ?? null,
    latestConfirmation,
    awaitingMine: mine,
    isMine: k.currentHolderId === userId,
  };
}
