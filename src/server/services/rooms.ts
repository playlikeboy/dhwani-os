/**
 * Rooms: configuration, weekly schedule, maintenance blocks and the check-in code.
 * The check-in code is only ever returned by getRoomAdmin / rotateCheckInCode.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import { bookings, roomAvailability, roomBlocks, roomOpenOverrides, rooms, userProfiles, users } from "@/db/schema";
import { fitsAvailability, type DateOverride, type WeeklyWindow } from "@/lib/availability";
import { BIT_MESRA_CALENDAR_2026_2027 } from "@/lib/bit-calendar";
import { formatRange, todayLocal, type LocalDate } from "@/lib/time";
import { openOverrideSchema, roomBlockSchema, roomPatchSchema, weeklyWindowsSchema } from "@/lib/validation/booking";
import { assertActiveMember, assertCan, type Actor } from "../actor";
import { audit } from "../audit";
import { newCheckInCode } from "../baseline";
import { conflict, invalid, notFound } from "../errors";
import { cancelBookingInternal } from "./bookings";

const PUBLIC_COLUMNS = {
  id: rooms.id,
  name: rooms.name,
  slug: rooms.slug,
  description: rooms.description,
  location: rooms.location,
  capacity: rooms.capacity,
  isActive: rooms.isActive,
};

function parse<T>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: ReadonlyArray<{ message: string }> } } },
  input: unknown,
): T {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid(r.error.issues[0]?.message ?? "Please check the form.");
  return r.data;
}

async function windowsOf(db: Executor, roomId: string): Promise<WeeklyWindow[]> {
  return db
    .select({
      weekday: roomAvailability.weekday,
      startMinute: roomAvailability.startMinute,
      endMinute: roomAvailability.endMinute,
    })
    .from(roomAvailability)
    .where(eq(roomAvailability.roomId, roomId))
    .orderBy(asc(roomAvailability.weekday), asc(roomAvailability.startMinute));
}

async function overridesOf(db: Executor, roomId: string): Promise<DateOverride[]> {
  try {
    return await db
      .select({
        id: roomOpenOverrides.id,
        startDate: roomOpenOverrides.startDate,
        endDate: roomOpenOverrides.endDate,
        startMinute: roomOpenOverrides.startMinute,
        endMinute: roomOpenOverrides.endMinute,
        title: roomOpenOverrides.title,
        kind: roomOpenOverrides.kind,
      })
      .from(roomOpenOverrides)
      .where(and(eq(roomOpenOverrides.roomId, roomId), eq(roomOpenOverrides.isActive, true)))
      .orderBy(asc(roomOpenOverrides.startDate), asc(roomOpenOverrides.startMinute));
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (code === "42P01") return [];
    throw err;
  }
}

/** Rooms as members see them (no check-in code). */
export async function getRooms(db: Executor, opts: { includeInactive?: boolean } = {}) {
  const list = await db
    .select(PUBLIC_COLUMNS)
    .from(rooms)
    .where(opts.includeInactive ? undefined : eq(rooms.isActive, true))
    .orderBy(asc(rooms.createdAt));
  const all = list.length
    ? await db
        .select()
        .from(roomAvailability)
        .where(inArray(roomAvailability.roomId, list.map((r) => r.id)))
        .orderBy(asc(roomAvailability.weekday), asc(roomAvailability.startMinute))
    : [];
  return list.map((r) => ({
    ...r,
    windows: all
      .filter((w) => w.roomId === r.id)
      .map((w) => ({ weekday: w.weekday, startMinute: w.startMinute, endMinute: w.endMinute })),
  }));
}

/** Full room record including the secret check-in code. rooms.manage only. */
export async function getRoomAdmin(db: Executor, actor: Actor, roomId?: string) {
  assertCan(actor, "rooms.manage");
  const [room] = roomId
    ? await db.select().from(rooms).where(eq(rooms.id, roomId))
    : await db.select().from(rooms).orderBy(asc(rooms.createdAt)).limit(1);
  if (!room) throw notFound("Room");
  return { ...room, windows: await windowsOf(db, room.id) };
}

export async function updateRoom(db: DB, actor: Actor, roomId: string, patch: unknown) {
  assertCan(actor, "rooms.manage");
  const data = parse(roomPatchSchema, patch);
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(rooms).where(eq(rooms.id, roomId)).for("update");
    if (!before) throw notFound("Room");
    const set: Partial<typeof rooms.$inferInsert> = {};
    if (data.name !== undefined) set.name = data.name;
    if (data.description !== undefined) set.description = data.description;
    if (data.location !== undefined) set.location = data.location;
    if (data.capacity !== undefined) set.capacity = data.capacity;
    if (data.isActive !== undefined) set.isActive = data.isActive;
    if (Object.keys(set).length === 0) throw invalid("Nothing to change.");
    const [after] = await tx.update(rooms).set(set).where(eq(rooms.id, roomId)).returning(PUBLIC_COLUMNS);
    await audit(tx, {
      actorId: actor.userId,
      action: "room.update",
      entityType: "room",
      entityId: roomId,
      metadata: {
        before: { name: before.name, description: before.description, location: before.location, capacity: before.capacity, isActive: before.isActive },
        after,
      },
    });
    return after!;
  });
}

/**
 * Replace a room's weekly schedule. Existing bookings are left untouched; the result
 * reports how many upcoming live bookings now fall outside the new hours so an admin
 * can deal with them deliberately.
 */
export async function setWeeklyAvailability(db: DB, actor: Actor, roomId: string, windows: unknown, now: Date = new Date()) {
  assertCan(actor, "rooms.manage");
  const data = parse(weeklyWindowsSchema, windows);
  const byDay = new Map<number, Array<{ startMinute: number; endMinute: number }>>();
  for (const w of data) byDay.set(w.weekday, [...(byDay.get(w.weekday) ?? []), w]);
  for (const list of byDay.values()) {
    list.sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < list.length; i++) {
      if (list[i]!.startMinute < list[i - 1]!.endMinute) throw invalid("Time windows on the same day must not overlap.");
    }
  }
  return db.transaction(async (tx) => {
    const [room] = await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId)).for("update");
    if (!room) throw notFound("Room");
    const before = await windowsOf(tx, roomId);
    await tx.delete(roomAvailability).where(eq(roomAvailability.roomId, roomId));
    if (data.length > 0) await tx.insert(roomAvailability).values(data.map((w) => ({ ...w, roomId })));
    const after = await windowsOf(tx, roomId);
    const overrides = await overridesOf(tx, roomId);
    const upcoming = await tx
      .select({ id: bookings.id, startsAt: bookings.startsAt, endsAt: bookings.endsAt })
      .from(bookings)
      .where(and(eq(bookings.roomId, roomId), inArray(bookings.status, ["pending", "confirmed"]), gt(bookings.endsAt, now)));
    const outside = upcoming.filter((b) => !fitsAvailability(b.startsAt, b.endsAt, after, overrides)).map((b) => b.id);
    await audit(tx, {
      actorId: actor.userId,
      action: "room.set_availability",
      entityType: "room",
      entityId: roomId,
      metadata: { before, after, bookingsOutsideNewHours: outside.length },
    });
    return { windows: after, bookingsOutsideNewHours: outside };
  });
}

/**
 * Block the room (maintenance, repairs, club use). If live bookings overlap, the block is
 * rejected unless `cancelConflicts` is set — then those bookings are cancelled and everyone
 * in them is notified.
 */
export async function createRoomBlock(db: DB, actor: Actor, input: unknown, now: Date = new Date()) {
  assertCan(actor, "rooms.manage");
  const data = parse(roomBlockSchema, input);
  if (data.endsAt <= now) throw invalid("That time has already passed.");
  return db.transaction(async (tx) => {
    const [room] = data.roomId
      ? await tx.select().from(rooms).where(eq(rooms.id, data.roomId))
      : await tx.select().from(rooms).orderBy(asc(rooms.createdAt)).limit(1);
    if (!room) throw notFound("Room");
    // Same lock the booking engine takes, so no booking can slip in while we check.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${room.id}))`);
    const clashing = await tx
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.roomId, room.id),
          inArray(bookings.status, ["pending", "confirmed"]),
          lt(bookings.startsAt, data.endsAt),
          gt(bookings.endsAt, data.startsAt),
        ),
      )
      .for("update");
    if (clashing.length > 0 && !data.cancelConflicts) {
      throw conflict(
        `${clashing.length} booking${clashing.length === 1 ? "" : "s"} overlap this block. Cancel them along with the block, or pick another time.`,
      );
    }
    for (const b of clashing) await cancelBookingInternal(tx, b, actor.userId, `Room blocked: ${data.reason}`, now);
    const [block] = await tx
      .insert(roomBlocks)
      .values({ roomId: room.id, startsAt: data.startsAt, endsAt: data.endsAt, reason: data.reason, createdBy: actor.userId })
      .returning();
    await audit(tx, {
      actorId: actor.userId,
      action: "room.block_create",
      entityType: "room_block",
      entityId: block!.id,
      metadata: {
        roomId: room.id,
        window: formatRange(data.startsAt, data.endsAt),
        reason: data.reason,
        cancelledBookings: clashing.map((b) => b.id),
      },
    });
    return { block: block!, cancelledBookings: clashing.map((b) => b.id) };
  });
}

export async function cancelRoomBlock(db: DB, actor: Actor, blockId: string, now: Date = new Date()) {
  assertCan(actor, "rooms.manage");
  return db.transaction(async (tx) => {
    const [block] = await tx.select().from(roomBlocks).where(eq(roomBlocks.id, blockId)).for("update");
    if (!block) throw notFound("Room block");
    if (block.cancelledAt) throw conflict("This block has already been removed.");
    const [updated] = await tx.update(roomBlocks).set({ cancelledAt: now }).where(eq(roomBlocks.id, blockId)).returning();
    await audit(tx, {
      actorId: actor.userId,
      action: "room.block_cancel",
      entityType: "room_block",
      entityId: blockId,
      metadata: { roomId: block.roomId, reason: block.reason },
    });
    return updated!;
  });
}

/** Blocks for the admin screen (or upcoming blocks for any active member). */
export async function listRoomBlocks(
  db: Executor,
  actor: Actor,
  opts: { roomId?: string; includePast?: boolean; includeCancelled?: boolean } = {},
  now: Date = new Date(),
) {
  assertActiveMember(actor);
  const admin = actor.permissions.has("rooms.manage");
  const includePast = admin && opts.includePast;
  const includeCancelled = admin && opts.includeCancelled;
  return db
    .select({
      id: roomBlocks.id,
      roomId: roomBlocks.roomId,
      roomName: rooms.name,
      startsAt: roomBlocks.startsAt,
      endsAt: roomBlocks.endsAt,
      reason: roomBlocks.reason,
      createdAt: roomBlocks.createdAt,
      cancelledAt: roomBlocks.cancelledAt,
      createdByName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
    })
    .from(roomBlocks)
    .innerJoin(rooms, eq(rooms.id, roomBlocks.roomId))
    .innerJoin(users, eq(users.id, roomBlocks.createdBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, roomBlocks.createdBy))
    .where(
      and(
        opts.roomId ? eq(roomBlocks.roomId, opts.roomId) : undefined,
        includePast ? undefined : gt(roomBlocks.endsAt, now),
        includeCancelled ? undefined : isNull(roomBlocks.cancelledAt),
      ),
    )
    .orderBy(includePast ? desc(roomBlocks.startsAt) : asc(roomBlocks.startsAt))
    .limit(200);
}

/** Issue a fresh check-in code (print a new QR afterwards). The old one stops working at once. */
export async function rotateCheckInCode(db: DB, actor: Actor, roomId: string) {
  assertCan(actor, "rooms.manage");
  const code = newCheckInCode();
  const res = await db.update(rooms).set({ checkInCode: code }).where(eq(rooms.id, roomId)).returning({ id: rooms.id });
  if (res.length === 0) throw notFound("Room");
  await audit(db, { actorId: actor.userId, action: "room.rotate_check_in_code", entityType: "room", entityId: roomId });
  return { roomId, checkInCode: code };
}

/* ───────────────────────────── holiday & special-open overrides ───────────────────────────── */

export type RoomOpenOverrideRow = {
  id: string;
  roomId: string;
  startDate: LocalDate;
  endDate: LocalDate;
  kind: string;
  title: string;
  startMinute: number;
  endMinute: number;
  isActive: boolean;
  createdAt: Date;
  createdByName: string | null;
};

/** Special open days / vacations / holidays for the admin screen or active members. */
export async function listOpenOverrides(
  db: Executor,
  actor: Actor,
  opts: { roomId?: string; includePast?: boolean; includeInactive?: boolean } = {},
  now: Date = new Date(),
): Promise<RoomOpenOverrideRow[]> {
  assertActiveMember(actor);
  const today = todayLocal(now);
  const admin = actor.permissions.has("rooms.manage");
  const includePast = admin && opts.includePast;
  const includeInactive = admin && opts.includeInactive;
  try {
    return await db
      .select({
        id: roomOpenOverrides.id,
        roomId: roomOpenOverrides.roomId,
        startDate: roomOpenOverrides.startDate,
        endDate: roomOpenOverrides.endDate,
        kind: roomOpenOverrides.kind,
        title: roomOpenOverrides.title,
        startMinute: roomOpenOverrides.startMinute,
        endMinute: roomOpenOverrides.endMinute,
        isActive: roomOpenOverrides.isActive,
        createdAt: roomOpenOverrides.createdAt,
        createdByName: sql<string | null>`coalesce(${userProfiles.displayName}, ${users.name})`,
      })
      .from(roomOpenOverrides)
      .leftJoin(users, eq(users.id, roomOpenOverrides.createdBy))
      .leftJoin(userProfiles, eq(userProfiles.userId, roomOpenOverrides.createdBy))
      .where(
        and(
          opts.roomId ? eq(roomOpenOverrides.roomId, opts.roomId) : undefined,
          includePast ? undefined : gte(roomOpenOverrides.endDate, today),
          includeInactive ? undefined : eq(roomOpenOverrides.isActive, true),
        ),
      )
      .orderBy(asc(roomOpenOverrides.startDate), asc(roomOpenOverrides.startMinute))
      .limit(200);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (code === "42P01") return [];
    throw err;
  }
}

/** Open the room for extra hours (or the whole day 00:00–24:00) on a holiday, event, or break. */
export async function createOpenOverride(db: DB, actor: Actor, input: unknown) {
  assertCan(actor, "rooms.manage");
  const data = parse(openOverrideSchema, input);
  return db.transaction(async (tx) => {
    const [room] = data.roomId
      ? await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, data.roomId))
      : await tx.select({ id: rooms.id }).from(rooms).orderBy(asc(rooms.createdAt)).limit(1);
    if (!room) throw notFound("Room");
    const [created] = await tx
      .insert(roomOpenOverrides)
      .values({
        roomId: room.id,
        startDate: data.startDate,
        endDate: data.endDate,
        kind: data.kind,
        title: data.title,
        startMinute: data.startMinute,
        endMinute: data.endMinute,
        createdBy: actor.userId,
      })
      .returning();
    await audit(tx, {
      actorId: actor.userId,
      action: "room.open_override_create",
      entityType: "room_open_override",
      entityId: created!.id,
      metadata: {
        roomId: room.id,
        startDate: data.startDate,
        endDate: data.endDate,
        kind: data.kind,
        title: data.title,
        startMinute: data.startMinute,
        endMinute: data.endMinute,
      },
    });
    return created!;
  });
}

export async function deleteOpenOverride(db: DB, actor: Actor, overrideId: string) {
  assertCan(actor, "rooms.manage");
  return db.transaction(async (tx) => {
    const [removed] = await tx.delete(roomOpenOverrides).where(eq(roomOpenOverrides.id, overrideId)).returning();
    if (!removed) throw notFound("Open schedule override");
    await audit(tx, {
      actorId: actor.userId,
      action: "room.open_override_delete",
      entityType: "room_open_override",
      entityId: overrideId,
      metadata: { roomId: removed.roomId, title: removed.title, startDate: removed.startDate, endDate: removed.endDate },
    });
    return removed;
  });
}

/** Idempotently insert the BIT Mesra 2026–2027 holiday & vacation calendar for a room. */
export async function seedBitMesraCalendar(db: DB, actor: Actor, roomId?: string) {
  assertCan(actor, "rooms.manage");
  return db.transaction(async (tx) => {
    const [room] = roomId
      ? await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, roomId))
      : await tx.select({ id: rooms.id }).from(rooms).where(eq(rooms.isActive, true)).orderBy(asc(rooms.createdAt)).limit(1);
    if (!room) throw notFound("Room");
    const existing = await tx
      .select({
        startDate: roomOpenOverrides.startDate,
        endDate: roomOpenOverrides.endDate,
        title: roomOpenOverrides.title,
      })
      .from(roomOpenOverrides)
      .where(eq(roomOpenOverrides.roomId, room.id));
    const seen = new Set(existing.map((e) => `${e.startDate}|${e.endDate}|${e.title}`));
    const missing = BIT_MESRA_CALENDAR_2026_2027.filter((e) => !seen.has(`${e.startDate}|${e.endDate}|${e.title}`));
    if (missing.length > 0) {
      await tx.insert(roomOpenOverrides).values(
        missing.map((e) => ({
          roomId: room.id,
          startDate: e.startDate,
          endDate: e.endDate,
          kind: e.kind,
          title: e.title,
          startMinute: e.startMinute,
          endMinute: e.endMinute,
          createdBy: actor.userId,
        })),
      );
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "room.seed_calendar",
      entityType: "room",
      entityId: room.id,
      metadata: { inserted: missing.length, total: BIT_MESRA_CALENDAR_2026_2027.length },
    });
    return { roomId: room.id, inserted: missing.length, total: BIT_MESRA_CALENDAR_2026_2027.length };
  });
}
