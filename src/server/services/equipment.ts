/**
 * Equipment inventory: items, maintenance history and member requests
 * (pending → approved → issued → returned). Items are retired, never deleted.
 *
 * available = quantity − Σ quantity of requests currently approved or issued.
 */
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import {
  bookingParticipants,
  bookings,
  equipment,
  equipmentMaintenance,
  equipmentRequests,
  userProfiles,
  users,
} from "@/db/schema";
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_REQUEST_STATUSES,
  createEquipmentSchema,
  decideEquipmentRequestSchema,
  equipmentRequestSchema,
  maintenanceSchema,
  updateEquipmentSchema,
} from "@/lib/validation/community";
import { assertActiveMember, assertCan, can, type Actor } from "../actor";
import { audit } from "../audit";
import { conflict, forbidden, invalid, notFound } from "../errors";
import { notify, usersWithPermission } from "../notify";

type EquipmentRow = typeof equipment.$inferSelect;
type RequestRow = typeof equipmentRequests.$inferSelect;
type RequestStatus = RequestRow["status"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the form.", fields);
}

// Explicit qualifier: Drizzle drops it for single-table selects, and a bare "id" would bind to r.id.
const committedSql = sql<number>`coalesce((
  SELECT sum(r.quantity)::int FROM ${equipmentRequests} r
  WHERE r.equipment_id = "equipment"."id" AND r.status IN ('approved', 'issued')), 0)`;

async function lockItem(tx: Executor, equipmentId: string): Promise<EquipmentRow> {
  const [item] = await tx.select().from(equipment).where(eq(equipment.id, equipmentId)).for("update");
  if (!item) throw notFound("Equipment");
  return item;
}

/** Units not promised to anyone. Call with the item row locked. */
async function availableUnits(tx: Executor, item: EquipmentRow, excludeRequestId?: string): Promise<number> {
  const [{ n } = { n: 0 }] = await tx
    .select({ n: sql<number>`coalesce(sum(${equipmentRequests.quantity}), 0)::int` })
    .from(equipmentRequests)
    .where(
      and(
        eq(equipmentRequests.equipmentId, item.id),
        inArray(equipmentRequests.status, ["approved", "issued"]),
        excludeRequestId ? sql`${equipmentRequests.id} <> ${excludeRequestId}` : undefined,
      ),
    );
  return Math.max(0, item.quantity - n);
}

/* ───────────────────────────── Inventory ───────────────────────────── */

export async function createEquipment(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertCan(actor, "equipment.manage");
  const data = parse(createEquipmentSchema, input);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(equipment).values(data).returning({ id: equipment.id });
    await audit(tx, {
      actorId: actor.userId,
      action: "equipment.create",
      entityType: "equipment",
      entityId: row!.id,
      metadata: { name: data.name, category: data.category, quantity: data.quantity },
    });
    return row!;
  });
}

export async function updateEquipment(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "equipment.manage");
  // Parse without defaults leaking in: only keys the caller actually sent are applied.
  const sent = new Set(Object.keys((input ?? {}) as Record<string, unknown>));
  const { equipmentId, ...parsed } = parse(updateEquipmentSchema, input);
  const set = Object.fromEntries(Object.entries(parsed).filter(([k, v]) => sent.has(k) && v !== undefined)) as Partial<
    typeof equipment.$inferInsert
  >;
  await db.transaction(async (tx) => {
    const item = await lockItem(tx, equipmentId);
    if (set.quantity !== undefined) {
      const committed = item.quantity - (await availableUnits(tx, item));
      if (set.quantity < committed) {
        throw conflict(`${committed} unit(s) are approved or issued right now — quantity can't go below that.`);
      }
    }
    if (Object.keys(set).length === 0) return;
    await tx.update(equipment).set(set).where(eq(equipment.id, equipmentId));
    await audit(tx, {
      actorId: actor.userId,
      action: "equipment.update",
      entityType: "equipment",
      entityId: equipmentId,
      metadata: { fields: Object.keys(set) },
    });
  });
}

/** Take an item out of circulation. History (maintenance, requests) is kept. */
export async function retireEquipment(db: DB, actor: Actor, equipmentId: string, restore = false): Promise<void> {
  assertCan(actor, "equipment.manage");
  if (!UUID_RE.test(equipmentId)) throw notFound("Equipment");
  await db.transaction(async (tx) => {
    const item = await lockItem(tx, equipmentId);
    if (item.isActive === restore) return;
    await tx.update(equipment).set({ isActive: restore }).where(eq(equipment.id, equipmentId));
    if (!restore) {
      // Nobody can be issued a retired item: close what is still open.
      const open = await tx
        .update(equipmentRequests)
        .set({ status: "rejected", decidedBy: actor.userId })
        .where(and(eq(equipmentRequests.equipmentId, equipmentId), inArray(equipmentRequests.status, ["pending", "approved"])))
        .returning({ id: equipmentRequests.id, userId: equipmentRequests.userId });
      for (const r of open) {
        await notify(tx, {
          userIds: [r.userId],
          category: "booking",
          title: `${item.name} is no longer available`,
          body: "The item was retired from the inventory, so your request was closed.",
          href: "/bookings",
          dedupeKey: `equipment-request:${r.id}:rejected`,
        });
      }
    }
    await audit(tx, {
      actorId: actor.userId,
      action: restore ? "equipment.restore" : "equipment.retire",
      entityType: "equipment",
      entityId: equipmentId,
      metadata: { name: item.name },
    });
  });
}

export async function addMaintenanceRecord(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertCan(actor, "equipment.manage");
  const data = parse(maintenanceSchema, input);
  return db.transaction(async (tx) => {
    const item = await lockItem(tx, data.equipmentId);
    const [row] = await tx
      .insert(equipmentMaintenance)
      .values({
        equipmentId: item.id,
        description: data.description,
        conditionAfter: data.conditionAfter ?? null,
        recordedBy: actor.userId,
      })
      .returning({ id: equipmentMaintenance.id });
    if (data.conditionAfter && data.conditionAfter !== item.condition) {
      await tx.update(equipment).set({ condition: data.conditionAfter }).where(eq(equipment.id, item.id));
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "equipment.maintenance",
      entityType: "equipment",
      entityId: item.id,
      metadata: { description: data.description, conditionBefore: item.condition, conditionAfter: data.conditionAfter ?? null },
    });
    return row!;
  });
}

export type EquipmentItem = {
  id: string;
  name: string;
  category: EquipmentRow["category"];
  brand: string | null;
  imageUrl: string | null;
  quantity: number;
  available: number;
  condition: EquipmentRow["condition"];
  storageLocation: string | null;
  notes: string | null;
  isActive: boolean;
  requestable: boolean;
  /** Public traffic light: working | damaged | under_repair | unknown. */
  status: EquipmentRow["status"];
  statusUpdatedAt: Date;
  lastVerifiedAt: Date | null;
};

const itemColumns = {
  id: equipment.id,
  name: equipment.name,
  category: equipment.category,
  brand: equipment.brand,
  imageUrl: equipment.imageUrl,
  quantity: equipment.quantity,
  committed: committedSql,
  condition: equipment.condition,
  storageLocation: equipment.storageLocation,
  notes: equipment.notes,
  isActive: equipment.isActive,
  status: equipment.status,
  statusUpdatedAt: equipment.statusUpdatedAt,
  lastVerifiedAt: equipment.lastVerifiedAt,
  imageUploadId: equipment.imageUploadId,
};

function toItem(
  r: Omit<EquipmentItem, "available" | "requestable"> & { committed: number; imageUploadId: string | null },
): EquipmentItem {
  const { committed, imageUploadId, ...rest } = r;
  const available = Math.max(0, r.quantity - committed);
  // Damaged or in-repair gear can't be handed out, whatever its stock says.
  const usable = r.status !== "damaged" && r.status !== "under_repair";
  return {
    ...rest,
    imageUrl: imageUploadId ? `/api/uploads/${imageUploadId}` : r.imageUrl,
    available,
    requestable: r.isActive && r.condition !== "out_of_service" && usable && available > 0,
  };
}

/** Members see items in circulation; inventory managers also see retired ones. */
export async function listEquipment(
  db: Executor,
  viewer: Actor,
  opts: { category?: string; q?: string; includeRetired?: boolean } = {},
): Promise<EquipmentItem[]> {
  assertActiveMember(viewer);
  const manager = can(viewer, "equipment.manage");
  const category = (EQUIPMENT_CATEGORIES as readonly string[]).includes(opts.category ?? "")
    ? (opts.category as EquipmentRow["category"])
    : undefined;
  const q = typeof opts.q === "string" ? opts.q.trim().slice(0, 80).replace(/[\\%_]/g, "\\$&") : "";
  const rows = await db
    .select(itemColumns)
    .from(equipment)
    .where(
      and(
        manager && opts.includeRetired !== false ? undefined : eq(equipment.isActive, true),
        category ? eq(equipment.category, category) : undefined,
        q ? or(ilike(equipment.name, `%${q}%`), ilike(equipment.brand, `%${q}%`)) : undefined,
      ),
    )
    .orderBy(desc(equipment.isActive), asc(equipment.category), asc(equipment.name));
  return rows.map(toItem);
}

export async function getEquipment(db: Executor, viewer: Actor, equipmentId: string) {
  assertActiveMember(viewer);
  if (!UUID_RE.test(equipmentId)) throw notFound("Equipment");
  const manager = can(viewer, "equipment.manage");
  const [row] = await db.select(itemColumns).from(equipment).where(eq(equipment.id, equipmentId));
  if (!row || (!row.isActive && !manager)) throw notFound("Equipment");
  const maintenance = await db
    .select({
      id: equipmentMaintenance.id,
      description: equipmentMaintenance.description,
      conditionAfter: equipmentMaintenance.conditionAfter,
      performedAt: equipmentMaintenance.performedAt,
      recordedByName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
    })
    .from(equipmentMaintenance)
    .innerJoin(users, eq(users.id, equipmentMaintenance.recordedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentMaintenance.recordedBy))
    .where(eq(equipmentMaintenance.equipmentId, equipmentId))
    .orderBy(desc(equipmentMaintenance.performedAt));
  // Members only see their own requests for the item; managers see all of them.
  const requests = await requestQuery(db, and(eq(equipmentRequests.equipmentId, equipmentId), manager ? undefined : eq(equipmentRequests.userId, viewer.userId)));
  return { ...toItem(row), maintenance, requests, canManage: manager };
}

/* ───────────────────────────── Requests ───────────────────────────── */

export async function requestEquipment(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertActiveMember(actor);
  const data = parse(equipmentRequestSchema, input);
  return db.transaction(async (tx) => {
    const item = await lockItem(tx, data.equipmentId);
    if (!item.isActive) throw conflict("This item has been retired from the inventory.");
    if (item.condition === "out_of_service") throw conflict("This item is out of service right now.");
    if (item.status === "damaged" || item.status === "under_repair") throw conflict("This item is damaged or being repaired — it can't be requested right now.");

    if (data.bookingId) {
      const [b] = await tx
        .select({ requestedBy: bookings.requestedBy, status: bookings.status, endsAt: bookings.endsAt })
        .from(bookings)
        .where(eq(bookings.id, data.bookingId));
      if (!b) throw notFound("Booking");
      let mine = b.requestedBy === actor.userId;
      if (!mine) {
        const [p] = await tx
          .select({ userId: bookingParticipants.userId })
          .from(bookingParticipants)
          .where(and(eq(bookingParticipants.bookingId, data.bookingId), eq(bookingParticipants.userId, actor.userId)));
        mine = Boolean(p);
      }
      if (!mine) throw forbidden("You can only request equipment for your own sessions.");
      if (b.status !== "pending" && b.status !== "confirmed") throw conflict(`That booking is ${b.status.replace("_", " ")}.`);
      if (b.endsAt <= new Date()) throw conflict("That session is already over.");
      const [dup] = await tx
        .select({ id: equipmentRequests.id })
        .from(equipmentRequests)
        .where(
          and(
            eq(equipmentRequests.equipmentId, item.id),
            eq(equipmentRequests.userId, actor.userId),
            eq(equipmentRequests.bookingId, data.bookingId),
            inArray(equipmentRequests.status, ["pending", "approved", "issued"]),
          ),
        );
      if (dup) throw conflict("You've already requested this item for that session.");
    }

    const available = await availableUnits(tx, item);
    if (data.quantity > available) {
      throw conflict(available === 0 ? `${item.name} is fully booked out right now.` : `Only ${available} of ${item.name} available.`);
    }
    const [row] = await tx
      .insert(equipmentRequests)
      .values({
        equipmentId: item.id,
        userId: actor.userId,
        bookingId: data.bookingId ?? null,
        quantity: data.quantity,
        note: data.note,
      })
      .returning({ id: equipmentRequests.id });
    await notify(tx, {
      userIds: await usersWithPermission(tx, "equipment.manage"),
      category: "admin",
      title: "Equipment request",
      body: `${actor.displayName} requested ${data.quantity} × ${item.name}.`,
      href: "/admin/equipment",
      dedupeKey: `equipment-request:${row!.id}:new`,
      exceptUserId: actor.userId,
    });
    return row!;
  });
}

async function lockRequest(tx: Executor, requestId: string): Promise<RequestRow> {
  if (!UUID_RE.test(requestId)) throw notFound("Request");
  const [req] = await tx.select().from(equipmentRequests).where(eq(equipmentRequests.id, requestId)).for("update");
  if (!req) throw notFound("Request");
  return req;
}

export async function cancelEquipmentRequest(db: DB, actor: Actor, requestId: string): Promise<void> {
  assertActiveMember(actor);
  await db.transaction(async (tx) => {
    const req = await lockRequest(tx, requestId);
    if (req.userId !== actor.userId) throw forbidden("You can only cancel your own requests.");
    if (req.status !== "pending") throw conflict(`This request is already ${req.status}.`);
    await tx.update(equipmentRequests).set({ status: "cancelled" }).where(eq(equipmentRequests.id, requestId));
  });
}

export async function decideEquipmentRequest(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "equipment.manage");
  const data = parse(decideEquipmentRequestSchema, input);
  await db.transaction(async (tx) => {
    // Lock order: item first, then request — same as requestEquipment, so no deadlocks.
    const [peek] = await tx
      .select({ equipmentId: equipmentRequests.equipmentId })
      .from(equipmentRequests)
      .where(eq(equipmentRequests.id, data.requestId));
    if (!peek) throw notFound("Request");
    const item = await lockItem(tx, peek.equipmentId);
    const req = await lockRequest(tx, data.requestId);
    if (req.status !== "pending") throw conflict(`This request is already ${req.status}.`);
    if (data.decision === "approve") {
      if (!item.isActive || item.condition === "out_of_service") throw conflict("This item is not in circulation.");
      const available = await availableUnits(tx, item);
      if (req.quantity > available) throw conflict(`Only ${available} of ${item.name} available — can't approve ${req.quantity}.`);
    }
    const status: RequestStatus = data.decision === "approve" ? "approved" : "rejected";
    await tx.update(equipmentRequests).set({ status, decidedBy: actor.userId }).where(eq(equipmentRequests.id, req.id));
    await audit(tx, {
      actorId: actor.userId,
      action: `equipment.request_${status}`,
      entityType: "equipment_request",
      entityId: req.id,
      metadata: { equipmentId: item.id, userId: req.userId, quantity: req.quantity },
    });
    await notify(tx, {
      userIds: [req.userId],
      category: "booking",
      title: status === "approved" ? `Equipment approved: ${item.name}` : `Equipment request declined: ${item.name}`,
      body: status === "approved" ? `${req.quantity} × ${item.name} is reserved for you.` : undefined,
      href: req.bookingId ? `/bookings/${req.bookingId}` : "/bookings",
      dedupeKey: `equipment-request:${req.id}:${status}`,
      exceptUserId: actor.userId,
    });
  });
}

async function advance(db: DB, actor: Actor, requestId: string, from: RequestStatus, to: "issued" | "returned") {
  assertCan(actor, "equipment.manage");
  await db.transaction(async (tx) => {
    const req = await lockRequest(tx, requestId);
    if (req.status === to) return;
    if (req.status !== from) throw conflict(`Only ${from} requests can be marked ${to} (this one is ${req.status}).`);
    await tx
      .update(equipmentRequests)
      .set(to === "issued" ? { status: to, issuedAt: new Date() } : { status: to, returnedAt: new Date() })
      .where(eq(equipmentRequests.id, requestId));
    await audit(tx, {
      actorId: actor.userId,
      action: `equipment.request_${to}`,
      entityType: "equipment_request",
      entityId: requestId,
      metadata: { equipmentId: req.equipmentId, userId: req.userId, quantity: req.quantity },
    });
  });
}

export const markIssued = (db: DB, actor: Actor, requestId: string) => advance(db, actor, requestId, "approved", "issued");
export const markReturned = (db: DB, actor: Actor, requestId: string) => advance(db, actor, requestId, "issued", "returned");

function requestQuery(db: Executor, where: ReturnType<typeof and>) {
  return db
    .select({
      id: equipmentRequests.id,
      equipmentId: equipmentRequests.equipmentId,
      equipmentName: equipment.name,
      equipmentCategory: equipment.category,
      userId: equipmentRequests.userId,
      userName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      userImage: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
      bookingId: equipmentRequests.bookingId,
      bookingTitle: bookings.title,
      bookingStartsAt: bookings.startsAt,
      quantity: equipmentRequests.quantity,
      status: equipmentRequests.status,
      note: equipmentRequests.note,
      issuedAt: equipmentRequests.issuedAt,
      returnedAt: equipmentRequests.returnedAt,
      createdAt: equipmentRequests.createdAt,
    })
    .from(equipmentRequests)
    .innerJoin(equipment, eq(equipment.id, equipmentRequests.equipmentId))
    .innerJoin(users, eq(users.id, equipmentRequests.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentRequests.userId))
    .leftJoin(bookings, eq(bookings.id, equipmentRequests.bookingId))
    .where(where)
    .orderBy(desc(equipmentRequests.createdAt))
    .limit(300);
}

/** Members always get only their own requests; inventory managers may list everyone's. */
export async function listEquipmentRequests(
  db: Executor,
  viewer: Actor,
  opts: { mine?: boolean; status?: string; bookingId?: string } = {},
) {
  assertActiveMember(viewer);
  const mineOnly = opts.mine === true || !can(viewer, "equipment.manage");
  const status = (EQUIPMENT_REQUEST_STATUSES as readonly string[]).includes(opts.status ?? "")
    ? (opts.status as RequestStatus)
    : undefined;
  return requestQuery(
    db,
    and(
      mineOnly ? eq(equipmentRequests.userId, viewer.userId) : undefined,
      status ? eq(equipmentRequests.status, status) : undefined,
      opts.bookingId && UUID_RE.test(opts.bookingId) ? eq(equipmentRequests.bookingId, opts.bookingId) : undefined,
    ),
  );
}
