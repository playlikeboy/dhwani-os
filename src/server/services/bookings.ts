/**
 * Booking engine.
 *
 * Guarantees
 * - Only approved, non-suspended members without a room ban can book, and only such
 *   members can be added as participants (outsiders can never get into a session).
 * - Every rule is enforced here on the server; the UI is only a convenience.
 * - Overlaps are impossible: a per-room advisory lock serialises writers so the
 *   friendly checks are race-free, and the PostgreSQL EXCLUDE constraint
 *   (`bookings_no_overlap`) is the final backstop.
 * - Every lifecycle step is appended to booking_events; admin interventions are audited.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import {
  bandMembers,
  bands,
  bookingAttendance,
  bookingEvents,
  bookingParticipants,
  bookings,
  clubMemberships,
  moderationActions,
  rateLimits,
  roomAvailability,
  roomBlocks,
  roomOpenOverrides,
  rooms,
  userProfiles,
  users,
} from "@/db/schema";
import { fitsAvailability, nextAvailableStarts, type DateOverride, type Interval, type WeeklyWindow } from "@/lib/availability";
import type { Settings } from "@/lib/settings-schema";
import {
  addDays,
  formatRange,
  fromLocal,
  localDateOf,
  startOfWeek,
  toLocalParts,
  todayLocal,
  type LocalDate,
} from "@/lib/time";
import {
  adminBookingFilterSchema,
  createBookingSchema,
  modifyBookingSchema,
  reasonSchema,
  type BookingStatus,
} from "@/lib/validation/booking";
import { assertActiveMember, assertCan, assertCanBook, can, loadActor, type Actor } from "../actor";
import { audit } from "../audit";
import { AppError, conflict, forbidden, invalid, notFound, pgCode, pgConstraint } from "../errors";
import { notify, usersWithPermission } from "../notify";
import { rateLimit } from "../rate-limit";
import { getSettings } from "../settings";
import { recordBookingAttendance, removeBookingAttendance } from "./activity";

export type BookingRow = typeof bookings.$inferSelect;
type RoomRow = typeof rooms.$inferSelect;

const MIN = 60_000;
const LIVE: BookingStatus[] = ["pending", "confirmed"];
/** Statuses that count against a member's daily / weekly quota. */
const QUOTA: BookingStatus[] = ["pending", "confirmed", "completed"];
/** A member may always undo a booking made moments ago, even inside the cancellation cutoff. */
const CANCEL_GRACE_MINUTES = 15;
const CHECKIN_MAX_FAILURES = 5;
const CHECKIN_FAILURE_WINDOW_SECONDS = 600;

const minutesBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / MIN);
const iso = (d: Date) => d.toISOString();

function zodFields(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  const fields: Record<string, string> = {};
  for (const i of issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  return fields;
}

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw invalid(r.error.issues[0]?.message ?? "Please check the form.", zodFields(r.error.issues));
  return r.data;
}

/* ───────────────────────────── internals ───────────────────────────── */

async function lockRoom(tx: Executor, roomId: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${roomId}))`);
}

async function resolveRoom(tx: Executor, roomId?: string | null): Promise<RoomRow> {
  if (roomId) {
    const [room] = await tx.select().from(rooms).where(eq(rooms.id, roomId));
    if (!room) throw notFound("Room");
    if (!room.isActive) throw conflict("This room is not open for bookings right now.");
    return room;
  }
  const [room] = await tx.select().from(rooms).where(eq(rooms.isActive, true)).orderBy(asc(rooms.createdAt)).limit(1);
  if (!room) throw conflict("No music room is open for bookings right now.");
  return room;
}

async function roomWindows(tx: Executor, roomId: string): Promise<WeeklyWindow[]> {
  return tx
    .select({
      weekday: roomAvailability.weekday,
      startMinute: roomAvailability.startMinute,
      endMinute: roomAvailability.endMinute,
    })
    .from(roomAvailability)
    .where(eq(roomAvailability.roomId, roomId));
}

async function roomOverrides(
  tx: Executor,
  roomId: string,
  range?: { fromDate: LocalDate; toDate: LocalDate },
): Promise<DateOverride[]> {
  try {
    return await tx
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
      .where(
        and(
          eq(roomOpenOverrides.roomId, roomId),
          eq(roomOpenOverrides.isActive, true),
          range ? lte(roomOpenOverrides.startDate, range.toDate) : undefined,
          range ? gte(roomOpenOverrides.endDate, range.fromDate) : undefined,
        ),
      )
      .orderBy(asc(roomOpenOverrides.startDate), asc(roomOpenOverrides.startMinute));
  } catch (err) {
    if (pgCode(err) === "42P01") return [];
    throw err;
  }
}

/** Of `ids`, those who are approved members and not currently suspended. */
async function activeMemberIds(tx: Executor, ids: string[], now: Date): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx
    .select({ userId: clubMemberships.userId })
    .from(clubMemberships)
    .where(
      and(
        inArray(clubMemberships.userId, ids),
        eq(clubMemberships.status, "active"),
        sql`NOT EXISTS (
          SELECT 1 FROM ${moderationActions} ma
          WHERE ma.user_id = ${clubMemberships.userId}
            AND ma.type = 'suspension'
            AND ma.reversed_at IS NULL
            AND ma.starts_at <= ${iso(now)}::timestamptz
            AND (ma.ends_at IS NULL OR ma.ends_at > ${iso(now)}::timestamptz)
        )`,
      ),
    );
  return new Set(rows.map((r) => r.userId));
}

async function countQuota(tx: Executor, userId: string, from: Date, to: Date, excludeId?: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .where(
      and(
        eq(bookings.requestedBy, userId),
        inArray(bookings.status, QUOTA),
        gte(bookings.startsAt, from),
        lt(bookings.startsAt, to),
        excludeId ? ne(bookings.id, excludeId) : undefined,
      ),
    );
  return row?.n ?? 0;
}

function dayBounds(date: LocalDate) {
  return { from: fromLocal(date, 0), to: fromLocal(addDays(date, 1), 0) };
}
function weekBounds(date: LocalDate) {
  const monday = startOfWeek(date);
  return { from: fromLocal(monday, 0), to: fromLocal(addDays(monday, 7), 0) };
}

/**
 * Shared slot validation for create + modify. `policy=false` (admin override) skips
 * duration bounds, notice and advance window — never availability, blocks or overlap.
 */
async function assertSlotFree(
  tx: Executor,
  o: {
    room: RoomRow;
    start: Date;
    end: Date;
    settings: Settings["booking"];
    now: Date;
    policy: boolean;
    excludeBookingId?: string;
  },
) {
  const { room, start, end, settings: s, now, policy } = o;
  if (!(end > start)) throw invalid("End time must be after start time.", { endsAt: "End time must be after start time" });
  if (start.getTime() % MIN !== 0 || end.getTime() % MIN !== 0) throw invalid("Times must be on whole minutes.");
  const duration = minutesBetween(start, end);
  const startMinute = toLocalParts(start).minuteOfDay;
  if (startMinute % s.slotIncrementMinutes !== 0 || duration % s.slotIncrementMinutes !== 0) {
    throw invalid(`Sessions start and end on ${s.slotIncrementMinutes}-minute steps.`, {
      startsAt: `Use ${s.slotIncrementMinutes}-minute steps`,
    });
  }
  if (end <= now) throw invalid("That time has already passed.", { startsAt: "That time has already passed" });

  if (policy) {
    if (duration < s.minDurationMinutes) {
      throw invalid(`Sessions must be at least ${s.minDurationMinutes} minutes.`, { endsAt: "Too short" });
    }
    if (duration > s.maxDurationMinutes) {
      throw invalid(`Sessions can be at most ${s.maxDurationMinutes} minutes.`, { endsAt: "Too long" });
    }
    if (start.getTime() < now.getTime() + s.minNoticeMinutes * MIN) {
      throw invalid(
        s.minNoticeMinutes > 0
          ? `Book at least ${s.minNoticeMinutes} minutes ahead.`
          : "That time has already passed.",
        { startsAt: "Too soon" },
      );
    }
    if (localDateOf(start) > addDays(todayLocal(now), s.maxAdvanceDays)) {
      throw invalid(`You can book up to ${s.maxAdvanceDays} days ahead.`, { startsAt: "Too far ahead" });
    }
  }

  const windows = await roomWindows(tx, room.id);
  const overrides = await roomOverrides(tx, room.id, {
    fromDate: addDays(localDateOf(start), -1),
    toDate: addDays(localDateOf(end), 1),
  });
  if (!fitsAvailability(start, end, windows, overrides)) {
    throw invalid("The music room is not open for the whole of that time.", { startsAt: "Outside room hours" });
  }

  const [block] = await tx
    .select({ reason: roomBlocks.reason })
    .from(roomBlocks)
    .where(
      and(eq(roomBlocks.roomId, room.id), isNull(roomBlocks.cancelledAt), lt(roomBlocks.startsAt, end), gt(roomBlocks.endsAt, start)),
    )
    .limit(1);
  if (block) throw conflict(`The room is blocked then: ${block.reason}`);

  const buffer = s.bufferMinutes * MIN;
  const near = await tx
    .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt })
    .from(bookings)
    .where(
      and(
        eq(bookings.roomId, room.id),
        inArray(bookings.status, LIVE),
        lt(bookings.startsAt, new Date(end.getTime() + buffer)),
        gt(bookings.endsAt, new Date(start.getTime() - buffer)),
        o.excludeBookingId ? ne(bookings.id, o.excludeBookingId) : undefined,
      ),
    );
  if (near.some((b) => b.startsAt < end && b.endsAt > start)) {
    throw conflict("That slot is already booked. Pick another time.");
  }
  if (near.length > 0) {
    throw conflict(`Leave a ${s.bufferMinutes}-minute gap between sessions.`);
  }
}

async function addEvent(
  tx: Executor,
  e: { bookingId: string; actorId: string | null; action: string; from?: BookingStatus | null; to?: BookingStatus | null; reason?: string | null },
) {
  await tx.insert(bookingEvents).values({
    bookingId: e.bookingId,
    actorId: e.actorId,
    action: e.action,
    fromStatus: e.from ?? null,
    toStatus: e.to ?? null,
    reason: e.reason ?? null,
  });
}

async function participantIdsOf(tx: Executor, bookingId: string): Promise<string[]> {
  const rows = await tx
    .select({ userId: bookingParticipants.userId })
    .from(bookingParticipants)
    .where(eq(bookingParticipants.bookingId, bookingId));
  return rows.map((r) => r.userId);
}

async function getBookingForUpdate(tx: Executor, bookingId: string): Promise<BookingRow> {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
  if (!b) throw notFound("Booking");
  return b;
}

async function isBandLead(tx: Executor, bandId: string | null, userId: string): Promise<boolean> {
  if (!bandId) return false;
  const [m] = await tx
    .select({ role: bandMembers.role })
    .from(bandMembers)
    .where(and(eq(bandMembers.bandId, bandId), eq(bandMembers.userId, userId), isNull(bandMembers.leftAt)));
  return m?.role === "leader" || m?.role === "co_leader";
}

async function clearAttendance(tx: Executor, booking: BookingRow) {
  const rows = await tx
    .select({ userId: bookingAttendance.userId })
    .from(bookingAttendance)
    .where(eq(bookingAttendance.bookingId, booking.id));
  for (const r of rows) await removeBookingAttendance(tx, booking, r.userId);
}

function translateOverlap(err: unknown): never {
  if (pgCode(err) === "23P01" || pgConstraint(err) === "bookings_no_overlap") {
    throw conflict("That slot was just taken. Pick another time.");
  }
  throw err;
}

/**
 * Cancel a live booking on behalf of the system / an admin flow (e.g. a maintenance block).
 * Caller holds the transaction; no permission checks here.
 */
export async function cancelBookingInternal(
  tx: Executor,
  booking: BookingRow,
  actorId: string | null,
  reason: string,
  now: Date = new Date(),
): Promise<void> {
  if (!LIVE.includes(booking.status)) return;
  await clearAttendance(tx, booking);
  await tx
    .update(bookings)
    .set({ status: "cancelled", cancelledBy: actorId, cancelledAt: now, cancelReason: reason })
    .where(eq(bookings.id, booking.id));
  await addEvent(tx, { bookingId: booking.id, actorId, action: "cancelled", from: booking.status, to: "cancelled", reason });
  await notify(tx, {
    userIds: [booking.requestedBy, ...(await participantIdsOf(tx, booking.id))],
    category: "booking",
    title: "Booking cancelled",
    body: `"${booking.title}" (${formatRange(booking.startsAt, booking.endsAt)}) was cancelled. ${reason}`,
    href: `/bookings/${booking.id}`,
    dedupeKey: `booking-cancelled:${booking.id}`,
    exceptUserId: actorId ?? undefined,
  });
}

/* ───────────────────────────── mutations ───────────────────────────── */

export async function createBooking(db: DB, actor: Actor, input: unknown, now: Date = new Date()): Promise<BookingRow> {
  assertActiveMember(actor);
  const data = parse(createBookingSchema, input);
  const isManager = can(actor, "bookings.manage");
  if ((data.onBehalfOf && data.onBehalfOf !== actor.userId) || data.override) {
    if (!isManager) throw forbidden("Only booking admins can book for others or override limits.");
  }
  const onBehalf = Boolean(data.onBehalfOf && data.onBehalfOf !== actor.userId);
  const policy = !(data.override && isManager);

  try {
    return await db.transaction(async (tx) => {
      const room = await resolveRoom(tx, data.roomId);
      await lockRoom(tx, room.id);

      // Who is the session for?
      let requester: Actor = actor;
      if (onBehalf) {
        const target = await loadActor(tx, data.onBehalfOf!, now);
        if (!target) throw notFound("Member");
        requester = target;
      }
      assertCanBook(requester);

      const settings = await getSettings(tx);
      const s = settings.booking;

      // Band checks.
      let bandName: string | null = null;
      let defaultParticipants: string[] = [];
      if (data.type === "band") {
        const [band] = await tx.select().from(bands).where(eq(bands.id, data.bandId!));
        if (!band) throw notFound("Band");
        if (band.status !== "approved") throw forbidden("Only approved bands can book the music room.");
        const members = await tx
          .select({ userId: bandMembers.userId })
          .from(bandMembers)
          .where(and(eq(bandMembers.bandId, band.id), isNull(bandMembers.leftAt)));
        const memberIds = members.map((m) => m.userId);
        if (!memberIds.includes(requester.userId)) {
          throw forbidden(onBehalf ? "That member is not in this band." : "You are not a member of this band.");
        }
        bandName = band.name;
        defaultParticipants = memberIds;
      }

      // Participants: requester always; everyone must be an active club member.
      const requested = [...new Set(data.participantIds)];
      const candidateIds = [
        ...new Set([requester.userId, ...(requested.length > 0 ? requested : defaultParticipants)]),
      ];
      const eligible = await activeMemberIds(tx, candidateIds, now);
      // Re-checked against the database inside the transaction, so a stale Actor
      // (suspended or removed a moment ago) can never slip a booking through.
      if (!eligible.has(requester.userId)) {
        throw forbidden(onBehalf ? "That member cannot book right now." : "Your membership is not active.");
      }
      let participantIds: string[];
      if (requested.length > 0) {
        const bad = candidateIds.filter((id) => !eligible.has(id));
        if (bad.length > 0) {
          throw invalid("Only approved, active club members can join a session.", {
            participantIds: "Remove people who are not active members",
          });
        }
        participantIds = candidateIds;
      } else {
        // Defaulted band line-up: silently leave out members who are not currently active.
        participantIds = candidateIds.filter((id) => eligible.has(id));
      }
      const cap = Math.min(s.maxParticipants, room.capacity);
      if (participantIds.length > cap) {
        throw invalid(`A session can have at most ${cap} people.`, { participantIds: `At most ${cap} people` });
      }

      await assertSlotFree(tx, { room, start: data.startsAt, end: data.endsAt, settings: s, now, policy });

      if (policy) {
        const date = localDateOf(data.startsAt);
        const day = dayBounds(date);
        const week = weekBounds(date);
        if ((await countQuota(tx, requester.userId, day.from, day.to)) >= s.dailyLimit) {
          throw conflict(`Daily limit reached: ${s.dailyLimit} booking${s.dailyLimit === 1 ? "" : "s"} per day.`);
        }
        if ((await countQuota(tx, requester.userId, week.from, week.to)) >= s.weeklyLimit) {
          throw conflict(`Weekly limit reached: ${s.weeklyLimit} bookings per week.`);
        }
      }

      // Admin-made bookings are confirmed outright; members go through approval if enabled.
      const status: BookingStatus = s.requireApproval && !isManager ? "pending" : "confirmed";
      const [booking] = await tx
        .insert(bookings)
        .values({
          roomId: room.id,
          title: data.title,
          type: data.type,
          bandId: data.type === "band" ? data.bandId! : null,
          requestedBy: requester.userId,
          createdBy: actor.userId,
          startsAt: data.startsAt,
          endsAt: data.endsAt,
          purpose: data.purpose,
          notes: data.notes,
          requestedEquipment: data.requestedEquipment,
          status,
          decidedBy: status === "confirmed" && isManager && s.requireApproval ? actor.userId : null,
          decidedAt: status === "confirmed" && isManager && s.requireApproval ? now : null,
        })
        .returning();
      if (!booking) throw new AppError("INTERNAL", "Could not create the booking.");

      await tx.insert(bookingParticipants).values(participantIds.map((userId) => ({ bookingId: booking.id, userId })));
      await addEvent(tx, {
        bookingId: booking.id,
        actorId: actor.userId,
        action: onBehalf ? "created_by_admin" : "created",
        to: status,
      });

      const when = formatRange(booking.startsAt, booking.endsAt);
      await notify(tx, {
        userIds: participantIds,
        category: "booking",
        title: bandName ? `${bandName}: session booked` : "You're in a session",
        body: `"${booking.title}" · ${when}${status === "pending" ? " (awaiting approval)" : ""}`,
        href: `/bookings/${booking.id}`,
        dedupeKey: `booking-created:${booking.id}`,
        exceptUserId: actor.userId,
      });
      if (status === "pending" && settings.notifications.notifyAdminsOnPending) {
        await notify(tx, {
          userIds: await usersWithPermission(tx, "bookings.manage"),
          category: "admin",
          title: "Booking needs approval",
          body: `${requester.displayName} requested "${booking.title}" · ${when}`,
          href: "/admin/bookings?status=pending",
          dedupeKey: `booking-pending:${booking.id}`,
          exceptUserId: actor.userId,
        });
      }
      if (onBehalf || !policy) {
        await audit(tx, {
          actorId: actor.userId,
          action: onBehalf ? "booking.create_on_behalf" : "booking.create_override",
          entityType: "booking",
          entityId: booking.id,
          metadata: { requestedBy: requester.userId, override: !policy, startsAt: iso(booking.startsAt), endsAt: iso(booking.endsAt) },
        });
      }
      return booking;
    });
  } catch (err) {
    translateOverlap(err);
  }
}

export async function cancelBooking(
  db: DB,
  actor: Actor,
  bookingId: string,
  reason?: string | null,
  now: Date = new Date(),
): Promise<BookingRow> {
  assertActiveMember(actor);
  const why = parse(reasonSchema, reason);
  return db.transaction(async (tx) => {
    const booking = await getBookingForUpdate(tx, bookingId);
    const isManager = can(actor, "bookings.manage");
    const isOwner = booking.requestedBy === actor.userId;
    const isLead = !isOwner && (await isBandLead(tx, booking.bandId, actor.userId));
    if (!isOwner && !isLead && !isManager) throw forbidden("You can't cancel this booking.");
    if (!LIVE.includes(booking.status)) throw conflict("This booking is no longer active.");

    const asMember = isOwner || isLead;
    if (asMember && !isManager) {
      if (now >= booking.startsAt) throw conflict("This session has already started.");
      const settings = await getSettings(tx);
      const cutoff = settings.booking.cancellationCutoffMinutes;
      const insideCutoff = now.getTime() > booking.startsAt.getTime() - cutoff * MIN;
      const justBooked = now.getTime() - booking.createdAt.getTime() <= CANCEL_GRACE_MINUTES * MIN;
      if (insideCutoff && !justBooked) {
        throw conflict(`Bookings can only be cancelled up to ${cutoff} minutes before they start. Ask an admin.`);
      }
    } else if (now >= booking.endsAt) {
      throw conflict("This session is already over.");
    }

    await clearAttendance(tx, booking);
    const [updated] = await tx
      .update(bookings)
      .set({ status: "cancelled", cancelledBy: actor.userId, cancelledAt: now, cancelReason: why })
      .where(eq(bookings.id, booking.id))
      .returning();
    await addEvent(tx, {
      bookingId: booking.id,
      actorId: actor.userId,
      action: asMember ? "cancelled" : "cancelled_by_admin",
      from: booking.status,
      to: "cancelled",
      reason: why,
    });
    await notify(tx, {
      userIds: [booking.requestedBy, ...(await participantIdsOf(tx, booking.id))],
      category: "booking",
      title: asMember ? "Session cancelled" : "An admin cancelled your booking",
      body: `"${booking.title}" · ${formatRange(booking.startsAt, booking.endsAt)}${why ? ` — ${why}` : ""}`,
      href: `/bookings/${booking.id}`,
      dedupeKey: `booking-cancelled:${booking.id}`,
      exceptUserId: actor.userId,
      // Members cancelling their own sessions only need the in-app ping; admin cancellations are emailed.
      ...(asMember
        ? {}
        : {
            email: {
              eyebrow: "Booking cancelled",
              tone: "important" as const,
              details: [
                { label: "Session", value: booking.title },
                { label: "When", value: formatRange(booking.startsAt, booking.endsAt) },
                ...(why ? [{ label: "Reason", value: why }] : []),
              ],
              cta: { label: "Book another slot", href: "/calendar" },
            },
          }),
    });
    if (!asMember) {
      await audit(tx, {
        actorId: actor.userId,
        action: "booking.cancel",
        entityType: "booking",
        entityId: booking.id,
        metadata: { reason: why, requestedBy: booking.requestedBy, previousStatus: booking.status },
      });
    }
    return updated!;
  });
}

export async function decideBooking(
  db: DB,
  actor: Actor,
  bookingId: string,
  decision: "approve" | "decline",
  reason?: string | null,
  now: Date = new Date(),
): Promise<BookingRow> {
  assertCan(actor, "bookings.manage");
  if (decision !== "approve" && decision !== "decline") throw invalid("Unknown decision.");
  const why = parse(reasonSchema, reason);
  return db.transaction(async (tx) => {
    const booking = await getBookingForUpdate(tx, bookingId);
    if (booking.status !== "pending") throw conflict("This booking has already been decided.");
    if (decision === "approve" && now >= booking.endsAt) throw conflict("This session's time has already passed.");
    const to: BookingStatus = decision === "approve" ? "confirmed" : "declined";
    const [updated] = await tx
      .update(bookings)
      .set({ status: to, decidedBy: actor.userId, decidedAt: now, cancelReason: decision === "decline" ? why : booking.cancelReason })
      .where(eq(bookings.id, booking.id))
      .returning();
    await addEvent(tx, {
      bookingId: booking.id,
      actorId: actor.userId,
      action: decision === "approve" ? "approved" : "declined",
      from: "pending",
      to,
      reason: why,
    });
    await notify(tx, {
      userIds: decision === "approve" ? [booking.requestedBy, ...(await participantIdsOf(tx, booking.id))] : [booking.requestedBy],
      category: "booking",
      title: decision === "approve" ? "Booking approved" : "Booking declined",
      body: `"${booking.title}" · ${formatRange(booking.startsAt, booking.endsAt)}${why ? ` — ${why}` : ""}`,
      href: `/bookings/${booking.id}`,
      dedupeKey: `booking-decided:${booking.id}`,
      exceptUserId: actor.userId,
      email: {
        eyebrow: decision === "approve" ? "Booking approved" : "Booking declined",
        tone: decision === "approve" ? "normal" : "important",
        details: [
          { label: "Session", value: booking.title },
          { label: "When", value: formatRange(booking.startsAt, booking.endsAt) },
          ...(why ? [{ label: "Note", value: why }] : []),
        ],
        cta: { label: "View booking", href: `/bookings/${booking.id}` },
      },
    });
    await audit(tx, {
      actorId: actor.userId,
      action: `booking.${decision}`,
      entityType: "booking",
      entityId: booking.id,
      metadata: { reason: why, requestedBy: booking.requestedBy },
    });
    return updated!;
  });
}

export async function modifyBooking(
  db: DB,
  actor: Actor,
  bookingId: string,
  patch: unknown,
  now: Date = new Date(),
): Promise<BookingRow> {
  assertCan(actor, "bookings.manage");
  const data = parse(modifyBookingSchema, patch);
  const notesProvided = typeof patch === "object" && patch !== null && "notes" in patch;
  try {
    return await db.transaction(async (tx) => {
      const [peek] = await tx.select({ roomId: bookings.roomId }).from(bookings).where(eq(bookings.id, bookingId));
      if (!peek) throw notFound("Booking");
      await lockRoom(tx, peek.roomId);
      const booking = await getBookingForUpdate(tx, bookingId);
      if (!LIVE.includes(booking.status)) throw conflict("Only pending or confirmed bookings can be modified.");

      const start = data.startsAt ?? booking.startsAt;
      const end = data.endsAt ?? booking.endsAt;
      const timeChanged = start.getTime() !== booking.startsAt.getTime() || end.getTime() !== booking.endsAt.getTime();
      if (timeChanged) {
        const [room] = await tx.select().from(rooms).where(eq(rooms.id, booking.roomId));
        const settings = await getSettings(tx);
        await assertSlotFree(tx, {
          room: room!,
          start,
          end,
          settings: settings.booking,
          now,
          policy: false,
          excludeBookingId: booking.id,
        });
      }
      const [updated] = await tx
        .update(bookings)
        .set({
          title: data.title ?? booking.title,
          purpose: data.purpose ?? booking.purpose,
          notes: notesProvided ? data.notes : booking.notes,
          startsAt: start,
          endsAt: end,
        })
        .where(eq(bookings.id, booking.id))
        .returning();
      const before = {
        title: booking.title,
        purpose: booking.purpose,
        notes: booking.notes,
        startsAt: iso(booking.startsAt),
        endsAt: iso(booking.endsAt),
      };
      const after = {
        title: updated!.title,
        purpose: updated!.purpose,
        notes: updated!.notes,
        startsAt: iso(updated!.startsAt),
        endsAt: iso(updated!.endsAt),
      };
      await addEvent(tx, {
        bookingId: booking.id,
        actorId: actor.userId,
        action: timeChanged ? "rescheduled" : "modified",
        from: booking.status,
        to: booking.status,
        reason: timeChanged ? `Moved to ${formatRange(start, end)}` : null,
      });
      await audit(tx, {
        actorId: actor.userId,
        action: "booking.modify",
        entityType: "booking",
        entityId: booking.id,
        metadata: { before, after },
      });
      await notify(tx, {
        userIds: [booking.requestedBy, ...(await participantIdsOf(tx, booking.id))],
        category: "booking",
        title: timeChanged ? "Session rescheduled by an admin" : "Session details updated",
        body: `"${updated!.title}" · ${formatRange(start, end)}`,
        href: `/bookings/${booking.id}`,
        dedupeKey: `booking-modified:${booking.id}:${iso(start)}:${iso(end)}:${updated!.title}`,
        exceptUserId: actor.userId,
        ...(timeChanged
          ? {
              email: {
                eyebrow: "Session rescheduled",
                tone: "important" as const,
                details: [
                  { label: "Session", value: updated!.title },
                  { label: "New time", value: formatRange(start, end) },
                  { label: "Was", value: formatRange(booking.startsAt, booking.endsAt) },
                ],
                cta: { label: "View booking", href: `/bookings/${booking.id}` },
              },
            }
          : {}),
      });
      return updated!;
    });
  } catch (err) {
    translateOverlap(err);
  }
}

/* ───────────────────────── attendance / check-in ───────────────────────── */

function codesMatch(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

const checkInKey = (userId: string) => `checkin-fail:${userId}`;

async function assertCheckInNotLocked(db: Executor, userId: string) {
  const [r] = await db.select().from(rateLimits).where(eq(rateLimits.key, checkInKey(userId)));
  if (r && r.count >= CHECKIN_MAX_FAILURES && r.resetAt > new Date()) {
    throw new AppError("RATE_LIMITED", "Too many wrong codes. Wait a few minutes or ask an admin to mark you present.");
  }
}

async function recordCheckInFailure(db: Executor, userId: string) {
  try {
    await rateLimit(db, checkInKey(userId), CHECKIN_MAX_FAILURES, CHECKIN_FAILURE_WINDOW_SECONDS);
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
  }
}

async function performCheckIn(db: DB, actor: Actor, bookingId: string, now: Date): Promise<{ booking: BookingRow; alreadyCheckedIn: boolean }> {
  return db.transaction(async (tx) => {
    const booking = await getBookingForUpdate(tx, bookingId);
    const [part] = await tx
      .select({ userId: bookingParticipants.userId })
      .from(bookingParticipants)
      .where(and(eq(bookingParticipants.bookingId, booking.id), eq(bookingParticipants.userId, actor.userId)));
    if (!part) throw forbidden("You are not part of this session.");
    if (booking.status !== "confirmed") throw conflict("Only confirmed sessions can be checked into.");
    const settings = await getSettings(tx);
    const opens = booking.startsAt.getTime() - settings.booking.checkInEarlyMinutes * MIN;
    if (now.getTime() < opens) {
      throw conflict(`Check-in opens ${settings.booking.checkInEarlyMinutes} minutes before the session starts.`);
    }
    if (now >= booking.endsAt) throw conflict("This session is over — ask an admin to confirm your attendance.");
    const { created } = await recordBookingAttendance(tx, booking, actor.userId, "check_in", actor.userId);
    if (created) await addEvent(tx, { bookingId: booking.id, actorId: actor.userId, action: "checked_in" });
    return { booking, alreadyCheckedIn: !created };
  });
}

/** Self check-in with the code displayed (as a QR) inside the music room. */
export async function checkIn(db: DB, actor: Actor, bookingId: string, code: string, now: Date = new Date()) {
  assertActiveMember(actor);
  if (typeof code !== "string" || code.length === 0 || code.length > 128) throw invalid("Enter the room code.");
  await assertCheckInNotLocked(db, actor.userId);
  const [row] = await db
    .select({ code: rooms.checkInCode })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .where(eq(bookings.id, bookingId));
  if (!row) throw notFound("Booking");
  if (!codesMatch(code.trim(), row.code)) {
    await recordCheckInFailure(db, actor.userId);
    throw invalid("That room code is not right. Scan the QR inside the music room.", { code: "Wrong code" });
  }
  return performCheckIn(db, actor, bookingId, now);
}

/** QR flow: the member scans the room code and we find their running session. */
export async function checkInByCode(db: DB, actor: Actor, code: string, now: Date = new Date()) {
  assertActiveMember(actor);
  if (typeof code !== "string" || code.length === 0 || code.length > 128) throw invalid("Invalid room code.");
  await assertCheckInNotLocked(db, actor.userId);
  const allRooms = await db.select({ id: rooms.id, code: rooms.checkInCode }).from(rooms);
  const room = allRooms.find((r) => codesMatch(code.trim(), r.code));
  if (!room) {
    await recordCheckInFailure(db, actor.userId);
    throw invalid("That room code is not right. Scan the QR inside the music room.", { code: "Wrong code" });
  }
  const settings = await getSettings(db);
  const early = settings.booking.checkInEarlyMinutes * MIN;
  const candidates = await db
    .select({ id: bookings.id, attended: bookingAttendance.userId })
    .from(bookings)
    .innerJoin(
      bookingParticipants,
      and(eq(bookingParticipants.bookingId, bookings.id), eq(bookingParticipants.userId, actor.userId)),
    )
    .leftJoin(
      bookingAttendance,
      and(eq(bookingAttendance.bookingId, bookings.id), eq(bookingAttendance.userId, actor.userId)),
    )
    .where(
      and(
        eq(bookings.roomId, room.id),
        eq(bookings.status, "confirmed"),
        lte(bookings.startsAt, new Date(now.getTime() + early)),
        gt(bookings.endsAt, now),
      ),
    )
    .orderBy(asc(bookings.startsAt));
  const target = candidates.find((c) => c.attended === null) ?? candidates[0];
  if (!target) throw conflict("You don't have a session in this room right now.");
  return performCheckIn(db, actor, target.id, now);
}

/** Admin confirmation of attendance (or undoing a mistaken mark). */
export async function setAttendance(
  db: DB,
  actor: Actor,
  bookingId: string,
  userId: string,
  present: boolean,
  now: Date = new Date(),
): Promise<BookingRow> {
  assertCan(actor, "bookings.manage");
  return db.transaction(async (tx) => {
    let booking = await getBookingForUpdate(tx, bookingId);
    if (!["confirmed", "completed", "no_show"].includes(booking.status)) {
      throw conflict("Attendance can only be recorded for confirmed sessions.");
    }
    if (now < booking.startsAt) throw conflict("This session has not started yet.");
    const [part] = await tx
      .select({ userId: bookingParticipants.userId })
      .from(bookingParticipants)
      .where(and(eq(bookingParticipants.bookingId, booking.id), eq(bookingParticipants.userId, userId)));
    if (!part) throw invalid("That member is not a participant of this session.");

    if (present) {
      await recordBookingAttendance(tx, booking, userId, "admin", actor.userId);
      const shouldComplete = booking.status === "no_show" || (booking.status === "confirmed" && now >= booking.endsAt);
      if (shouldComplete) {
        const from = booking.status;
        [booking] = (await tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, booking.id)).returning()) as [BookingRow];
        await addEvent(tx, { bookingId: booking.id, actorId: actor.userId, action: "completed", from, to: "completed" });
      }
    } else {
      await removeBookingAttendance(tx, booking, userId);
    }
    await addEvent(tx, {
      bookingId: booking.id,
      actorId: actor.userId,
      action: present ? "attendance_marked" : "attendance_removed",
      reason: userId,
    });
    await audit(tx, {
      actorId: actor.userId,
      action: present ? "booking.attendance_mark" : "booking.attendance_remove",
      entityType: "booking",
      entityId: booking.id,
      metadata: { userId },
    });
    return booking;
  });
}

export async function markNoShow(db: DB, actor: Actor, bookingId: string, now: Date = new Date()): Promise<BookingRow> {
  assertCan(actor, "bookings.manage");
  return db.transaction(async (tx) => {
    const booking = await getBookingForUpdate(tx, bookingId);
    if (!["confirmed", "completed"].includes(booking.status)) throw conflict("Only confirmed or completed sessions can be marked no-show.");
    if (now < booking.startsAt) throw conflict("This session has not started yet.");
    await clearAttendance(tx, booking);
    const [updated] = await tx.update(bookings).set({ status: "no_show" }).where(eq(bookings.id, booking.id)).returning();
    await addEvent(tx, { bookingId: booking.id, actorId: actor.userId, action: "marked_no_show", from: booking.status, to: "no_show" });
    await audit(tx, {
      actorId: actor.userId,
      action: "booking.mark_no_show",
      entityType: "booking",
      entityId: booking.id,
      metadata: { previousStatus: booking.status },
    });
    await notify(tx, {
      userIds: [booking.requestedBy],
      category: "booking",
      title: "Session marked as no-show",
      body: `"${booking.title}" · ${formatRange(booking.startsAt, booking.endsAt)}`,
      href: `/bookings/${booking.id}`,
      dedupeKey: `booking-no-show:${booking.id}`,
      exceptUserId: actor.userId,
    });
    return updated!;
  });
}

export async function markCompleted(db: DB, actor: Actor, bookingId: string, now: Date = new Date()): Promise<BookingRow> {
  assertCan(actor, "bookings.manage");
  return db.transaction(async (tx) => {
    const booking = await getBookingForUpdate(tx, bookingId);
    if (!["confirmed", "no_show"].includes(booking.status)) throw conflict("Only confirmed or no-show sessions can be marked completed.");
    if (now < booking.startsAt) throw conflict("This session has not started yet.");
    const [updated] = await tx.update(bookings).set({ status: "completed" }).where(eq(bookings.id, booking.id)).returning();
    await addEvent(tx, { bookingId: booking.id, actorId: actor.userId, action: "marked_completed", from: booking.status, to: "completed" });
    await audit(tx, {
      actorId: actor.userId,
      action: "booking.mark_completed",
      entityType: "booking",
      entityId: booking.id,
      metadata: { previousStatus: booking.status },
    });
    return updated!;
  });
}

/**
 * Housekeeping (cron + lazily from dashboards). Idempotent.
 * - confirmed & ended & someone attended           → completed
 * - confirmed & ended > grace ago & nobody attended → no_show
 * - pending & start passed                          → declined (expired)
 */
export async function finalizePastBookings(db: DB, now: Date = new Date()) {
  return db.transaction(async (tx) => {
    const settings = await getSettings(tx);
    const graceEnd = new Date(now.getTime() - settings.booking.noShowGraceMinutes * MIN);
    const attended = sql`EXISTS (SELECT 1 FROM ${bookingAttendance} ba WHERE ba.booking_id = ${bookings.id})`;

    const completed = await tx
      .update(bookings)
      .set({ status: "completed" })
      .where(and(eq(bookings.status, "confirmed"), lte(bookings.endsAt, now), attended))
      .returning({ id: bookings.id });
    const noShow = await tx
      .update(bookings)
      .set({ status: "no_show" })
      .where(and(eq(bookings.status, "confirmed"), lte(bookings.endsAt, graceEnd), sql`NOT ${attended}`))
      .returning({ id: bookings.id });
    const expired = await tx
      .update(bookings)
      .set({ status: "declined", decidedAt: now, cancelReason: "Expired without approval" })
      .where(and(eq(bookings.status, "pending"), lte(bookings.startsAt, now)))
      .returning({ id: bookings.id });

    const events = [
      ...completed.map((b) => ({ bookingId: b.id, actorId: null, action: "auto_completed", fromStatus: "confirmed" as const, toStatus: "completed" as const, reason: null })),
      ...noShow.map((b) => ({ bookingId: b.id, actorId: null, action: "auto_no_show", fromStatus: "confirmed" as const, toStatus: "no_show" as const, reason: "Nobody checked in" })),
      ...expired.map((b) => ({ bookingId: b.id, actorId: null, action: "auto_expired", fromStatus: "pending" as const, toStatus: "declined" as const, reason: "Expired without approval" })),
    ];
    if (events.length > 0) await tx.insert(bookingEvents).values(events);
    return { completed: completed.length, noShow: noShow.length, expired: expired.length };
  });
}

/* ─────────────────────────────── queries ─────────────────────────────── */

export type ScheduleBooking = {
  id: string;
  roomId: string;
  title: string;
  type: "individual" | "band";
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  bookedBy: string;
  bandName: string | null;
  bandSlug: string | null;
  isMine: boolean;
  isParticipant: boolean;
};
export type ScheduleBlock = { id: string; roomId: string; startsAt: Date; endsAt: Date; reason: string };

/** Everything occupying the room(s) in [from, to) — for the calendar. Respects visibility settings. */
export async function getSchedule(
  db: Executor,
  viewer: Actor,
  range: { from: Date; to: Date; roomId?: string },
): Promise<{ bookings: ScheduleBooking[]; blocks: ScheduleBlock[] }> {
  assertActiveMember(viewer);
  const settings = await getSettings(db);
  const isManager = can(viewer, "bookings.manage") || can(viewer, "members.view");
  const rows = await db
    .select({
      id: bookings.id,
      roomId: bookings.roomId,
      title: bookings.title,
      type: bookings.type,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      requestedBy: bookings.requestedBy,
      requesterName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      requesterVisibility: userProfiles.visibility,
      bandName: bands.name,
      bandSlug: bands.slug,
      participant: bookingParticipants.userId,
    })
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.requestedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
    .leftJoin(bands, eq(bands.id, bookings.bandId))
    .leftJoin(
      bookingParticipants,
      and(eq(bookingParticipants.bookingId, bookings.id), eq(bookingParticipants.userId, viewer.userId)),
    )
    .where(
      and(
        inArray(bookings.status, ["pending", "confirmed", "completed", "no_show"]),
        lt(bookings.startsAt, range.to),
        gt(bookings.endsAt, range.from),
        range.roomId ? eq(bookings.roomId, range.roomId) : undefined,
      ),
    )
    .orderBy(asc(bookings.startsAt));

  const out: ScheduleBooking[] = rows.map((r) => {
    const isMine = r.requestedBy === viewer.userId;
    const isParticipant = r.participant !== null;
    const insider = isMine || isParticipant || isManager;
    const hideAll = !settings.visibility.showBookerNames && !insider;
    const hideName = hideAll || (r.requesterVisibility === "admins" && !insider);
    return {
      id: r.id,
      roomId: r.roomId,
      title: hideAll ? "Reserved" : r.title,
      type: r.type,
      status: r.status,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      bookedBy: hideName ? "Member" : r.requesterName,
      bandName: r.bandName,
      bandSlug: r.bandSlug,
      isMine,
      isParticipant,
    };
  });

  const blocks = await db
    .select({
      id: roomBlocks.id,
      roomId: roomBlocks.roomId,
      startsAt: roomBlocks.startsAt,
      endsAt: roomBlocks.endsAt,
      reason: roomBlocks.reason,
    })
    .from(roomBlocks)
    .where(
      and(
        isNull(roomBlocks.cancelledAt),
        lt(roomBlocks.startsAt, range.to),
        gt(roomBlocks.endsAt, range.from),
        range.roomId ? eq(roomBlocks.roomId, range.roomId) : undefined,
      ),
    )
    .orderBy(asc(roomBlocks.startsAt));
  return { bookings: out, blocks };
}

export async function getBookingDetail(db: Executor, viewer: Actor, bookingId: string, now: Date = new Date()) {
  assertActiveMember(viewer);
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) throw notFound("Booking");
  const [row] = await db
    .select({
      booking: bookings,
      roomName: rooms.name,
      roomLocation: rooms.location,
      bandName: bands.name,
      bandSlug: bands.slug,
      requesterName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      requesterImage: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
      requesterVisibility: userProfiles.visibility,
    })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .innerJoin(users, eq(users.id, bookings.requestedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
    .leftJoin(bands, eq(bands.id, bookings.bandId))
    .where(eq(bookings.id, bookingId));
  if (!row) throw notFound("Booking");
  const b = row.booking;
  const settings = await getSettings(db);

  const people = await db
    .select({
      userId: bookingParticipants.userId,
      displayName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
      primaryRole: userProfiles.primaryRole,
      method: bookingAttendance.method,
      checkedInAt: bookingAttendance.checkedInAt,
    })
    .from(bookingParticipants)
    .innerJoin(users, eq(users.id, bookingParticipants.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, bookingParticipants.userId))
    .leftJoin(
      bookingAttendance,
      and(eq(bookingAttendance.bookingId, bookingParticipants.bookingId), eq(bookingAttendance.userId, bookingParticipants.userId)),
    )
    .where(eq(bookingParticipants.bookingId, b.id))
    .orderBy(asc(bookingParticipants.addedAt));

  const isManager = can(viewer, "bookings.manage");
  const isOwner = b.requestedBy === viewer.userId;
  const isParticipant = people.some((p) => p.userId === viewer.userId);
  const isLead = !isOwner && (await isBandLead(db, b.bandId, viewer.userId));
  const insider = isOwner || isParticipant || isLead || isManager;
  const hideAll = !settings.visibility.showBookerNames && !insider;
  const hideName = hideAll || (row.requesterVisibility === "admins" && !insider);

  const events = insider
    ? await db
        .select({
          id: bookingEvents.id,
          action: bookingEvents.action,
          fromStatus: bookingEvents.fromStatus,
          toStatus: bookingEvents.toStatus,
          reason: bookingEvents.reason,
          createdAt: bookingEvents.createdAt,
          actorName: sql<string | null>`coalesce(${userProfiles.displayName}, ${users.name})`,
        })
        .from(bookingEvents)
        .leftJoin(users, eq(users.id, bookingEvents.actorId))
        .leftJoin(userProfiles, eq(userProfiles.userId, bookingEvents.actorId))
        .where(eq(bookingEvents.bookingId, b.id))
        .orderBy(asc(bookingEvents.createdAt))
    : [];

  const live = LIVE.includes(b.status);
  const cutoff = settings.booking.cancellationCutoffMinutes * MIN;
  const memberCanCancel =
    (isOwner || isLead) &&
    live &&
    now < b.startsAt &&
    (now.getTime() <= b.startsAt.getTime() - cutoff || now.getTime() - b.createdAt.getTime() <= CANCEL_GRACE_MINUTES * MIN);
  const me = people.find((p) => p.userId === viewer.userId);
  const checkInOpen =
    b.status === "confirmed" &&
    now.getTime() >= b.startsAt.getTime() - settings.booking.checkInEarlyMinutes * MIN &&
    now < b.endsAt;

  return {
    id: b.id,
    title: hideAll ? "Reserved" : b.title,
    type: b.type,
    status: b.status,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    durationMinutes: minutesBetween(b.startsAt, b.endsAt),
    purpose: hideAll ? null : b.purpose,
    notes: insider ? b.notes : null,
    requestedEquipment: insider ? b.requestedEquipment : null,
    cancelReason: insider ? b.cancelReason : null,
    cancelledAt: b.cancelledAt,
    createdAt: b.createdAt,
    createdByAdmin: b.createdBy !== b.requestedBy,
    room: { id: b.roomId, name: row.roomName, location: row.roomLocation },
    band: b.bandId ? { id: b.bandId, name: row.bandName!, slug: row.bandSlug! } : null,
    requester: {
      userId: hideName ? null : b.requestedBy,
      displayName: hideName ? "Member" : row.requesterName,
      image: hideName ? null : row.requesterImage,
    },
    participants: hideAll
      ? []
      : people.map((p) => ({
          userId: p.userId,
          displayName: p.displayName,
          image: p.image,
          primaryRole: p.primaryRole,
          attended: p.method !== null,
          method: p.method,
          checkedInAt: p.checkedInAt,
        })),
    participantCount: people.length,
    events,
    viewer: {
      isOwner,
      isParticipant,
      canCancel: memberCanCancel || (isManager && live && now < b.endsAt),
      canCheckIn: isParticipant && checkInOpen && !me?.method,
      hasCheckedIn: Boolean(me?.method),
      canManage: isManager,
    },
  };
}

export type MyBookingsScope = "upcoming" | "past" | "cancelled" | "all";

/** Bookings the user requested or participates in. */
export async function listMyBookings(
  db: Executor,
  userId: string,
  opts: { scope?: MyBookingsScope; limit?: number } = {},
  now: Date = new Date(),
) {
  const scope = opts.scope ?? "upcoming";
  const mine = or(
    eq(bookings.requestedBy, userId),
    sql`EXISTS (SELECT 1 FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id} AND bp.user_id = ${userId})`,
  );
  let where: SQL | undefined;
  let order = desc(bookings.startsAt);
  if (scope === "upcoming") {
    where = and(mine, inArray(bookings.status, LIVE), gt(bookings.endsAt, now));
    order = asc(bookings.startsAt);
  } else if (scope === "past") {
    where = and(mine, inArray(bookings.status, ["confirmed", "completed", "no_show"]), lte(bookings.endsAt, now));
  } else if (scope === "cancelled") {
    where = and(mine, inArray(bookings.status, ["cancelled", "declined"]));
  } else {
    where = mine;
  }
  return db
    .select({
      id: bookings.id,
      title: bookings.title,
      type: bookings.type,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      purpose: bookings.purpose,
      requestedBy: bookings.requestedBy,
      cancelReason: bookings.cancelReason,
      cancelledAt: bookings.cancelledAt,
      bandName: bands.name,
      bandSlug: bands.slug,
      roomName: rooms.name,
      isRequester: sql<boolean>`${bookings.requestedBy} = ${userId}`,
      attended: sql<boolean>`EXISTS (SELECT 1 FROM ${bookingAttendance} ba WHERE ba.booking_id = ${bookings.id} AND ba.user_id = ${userId})`,
      participantCount: sql<number>`(SELECT count(*)::int FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id})`,
    })
    .from(bookings)
    .innerJoin(rooms, eq(rooms.id, bookings.roomId))
    .leftJoin(bands, eq(bands.id, bookings.bandId))
    .where(where)
    .orderBy(order)
    .limit(Math.min(opts.limit ?? 100, 500));
}

export async function listBookingsAdmin(db: Executor, actor: Actor, filters: unknown = {}) {
  assertCan(actor, "bookings.manage");
  const f = parse(adminBookingFilterSchema, filters ?? {});
  const requesterName = sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`;
  const q = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const where = and(
    f.status ? eq(bookings.status, f.status) : undefined,
    f.from ? gte(bookings.endsAt, f.from) : undefined,
    f.to ? lt(bookings.startsAt, f.to) : undefined,
    q ? or(ilike(bookings.title, q), ilike(users.name, q), ilike(userProfiles.displayName, q), ilike(bands.name, q), ilike(users.email, q)) : undefined,
  );
  const base = () =>
    db
      .select({
        id: bookings.id,
        title: bookings.title,
        type: bookings.type,
        status: bookings.status,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        purpose: bookings.purpose,
        createdAt: bookings.createdAt,
        requestedBy: bookings.requestedBy,
        requesterName,
        requesterEmail: users.email,
        requesterImage: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
        bandName: bands.name,
        bandSlug: bands.slug,
        roomName: rooms.name,
        participantCount: sql<number>`(SELECT count(*)::int FROM ${bookingParticipants} bp WHERE bp.booking_id = ${bookings.id})`,
        attendedCount: sql<number>`(SELECT count(*)::int FROM ${bookingAttendance} ba WHERE ba.booking_id = ${bookings.id})`,
      })
      .from(bookings)
      .innerJoin(rooms, eq(rooms.id, bookings.roomId))
      .innerJoin(users, eq(users.id, bookings.requestedBy))
      .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
      .leftJoin(bands, eq(bands.id, bookings.bandId));
  const rows = await base()
    .where(where)
    .orderBy(f.status === "pending" ? asc(bookings.startsAt) : desc(bookings.startsAt))
    .limit(f.limit)
    .offset(f.offset);
  const [count] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(bookings)
    .innerJoin(users, eq(users.id, bookings.requestedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
    .leftJoin(bands, eq(bands.id, bookings.bandId))
    .where(where);
  return { rows, total: count?.n ?? 0 };
}

async function busyIntervals(db: Executor, roomId: string, from: Date, to: Date, bufferMinutes: number): Promise<Interval[]> {
  const live = await db
    .select({ start: bookings.startsAt, end: bookings.endsAt })
    .from(bookings)
    .where(and(eq(bookings.roomId, roomId), inArray(bookings.status, LIVE), lt(bookings.startsAt, to), gt(bookings.endsAt, from)));
  const blocks = await db
    .select({ start: roomBlocks.startsAt, end: roomBlocks.endsAt })
    .from(roomBlocks)
    .where(and(eq(roomBlocks.roomId, roomId), isNull(roomBlocks.cancelledAt), lt(roomBlocks.startsAt, to), gt(roomBlocks.endsAt, from)));
  const pad = bufferMinutes * MIN;
  return [
    ...live.map((b) => ({ start: new Date(b.start.getTime() - pad), end: new Date(b.end.getTime() + pad) })),
    ...blocks,
  ];
}

/** The next free starts of the given length, honouring hours, blocks, buffer, notice and advance window. */
export async function getNextAvailable(
  db: Executor,
  opts: { durationMinutes?: number; limit?: number; roomId?: string } = {},
  now: Date = new Date(),
): Promise<Array<{ start: Date; end: Date; roomId: string }>> {
  const settings = await getSettings(db);
  const s = settings.booking;
  const [room] = opts.roomId
    ? await db.select().from(rooms).where(and(eq(rooms.id, opts.roomId), eq(rooms.isActive, true)))
    : await db.select().from(rooms).where(eq(rooms.isActive, true)).orderBy(asc(rooms.createdAt)).limit(1);
  if (!room) return [];
  const duration = Math.max(s.minDurationMinutes, Math.min(opts.durationMinutes ?? s.defaultDurationMinutes, s.maxDurationMinutes));
  const limit = Math.max(1, Math.min(opts.limit ?? 4, 24));
  const from = new Date(now.getTime() + s.minNoticeMinutes * MIN);
  const horizonEnd = fromLocal(addDays(todayLocal(now), s.maxAdvanceDays + 1), 0);
  const busy = await busyIntervals(db, room.id, from, new Date(horizonEnd.getTime() + duration * MIN), s.bufferMinutes);
  const windows = await roomWindows(db, room.id);
  const overrides = await roomOverrides(db, room.id, {
    fromDate: todayLocal(now),
    toDate: addDays(todayLocal(now), s.maxAdvanceDays + 2),
  });
  return nextAvailableStarts({
    from,
    horizonDays: s.maxAdvanceDays,
    durationMinutes: duration,
    increment: s.slotIncrementMinutes,
    windows,
    overrides,
    busy,
    limit,
  }).map((i) => ({ ...i, roomId: room.id }));
}

/** Everything the booking form needs. Never exposes the room check-in code. */
export async function getBookingContext(db: Executor, actor: Actor, date?: LocalDate, now: Date = new Date()) {
  const settings = await getSettings(db);
  const s = settings.booking;
  const roomRows = await db
    .select({
      id: rooms.id,
      name: rooms.name,
      slug: rooms.slug,
      description: rooms.description,
      location: rooms.location,
      capacity: rooms.capacity,
    })
    .from(rooms)
    .where(eq(rooms.isActive, true))
    .orderBy(asc(rooms.createdAt));
  const windowRows = roomRows.length
    ? await db
        .select({
          roomId: roomAvailability.roomId,
          weekday: roomAvailability.weekday,
          startMinute: roomAvailability.startMinute,
          endMinute: roomAvailability.endMinute,
        })
        .from(roomAvailability)
        .where(inArray(roomAvailability.roomId, roomRows.map((r) => r.id)))
        .orderBy(asc(roomAvailability.weekday), asc(roomAvailability.startMinute))
    : [];
  const overrideFrom = addDays(todayLocal(now), -31);
  let overrideRows: Array<{
    id: string;
    roomId: string;
    startDate: LocalDate;
    endDate: LocalDate;
    startMinute: number;
    endMinute: number;
    title: string;
    kind: string;
  }> = [];
  if (roomRows.length) {
    try {
      overrideRows = await db
        .select({
          id: roomOpenOverrides.id,
          roomId: roomOpenOverrides.roomId,
          startDate: roomOpenOverrides.startDate,
          endDate: roomOpenOverrides.endDate,
          startMinute: roomOpenOverrides.startMinute,
          endMinute: roomOpenOverrides.endMinute,
          title: roomOpenOverrides.title,
          kind: roomOpenOverrides.kind,
        })
        .from(roomOpenOverrides)
        .where(
          and(
            inArray(roomOpenOverrides.roomId, roomRows.map((r) => r.id)),
            eq(roomOpenOverrides.isActive, true),
            gte(roomOpenOverrides.endDate, overrideFrom),
          ),
        )
        .orderBy(asc(roomOpenOverrides.startDate), asc(roomOpenOverrides.startMinute));
    } catch (err) {
      if (pgCode(err) !== "42P01") throw err;
    }
  }
  const myBands = await db
    .select({ id: bands.id, name: bands.name, slug: bands.slug, role: bandMembers.role, accentColor: bands.accentColor })
    .from(bandMembers)
    .innerJoin(bands, eq(bands.id, bandMembers.bandId))
    .where(and(eq(bandMembers.userId, actor.userId), isNull(bandMembers.leftAt), eq(bands.status, "approved")))
    .orderBy(asc(bands.name));

  const day = date ?? todayLocal(now);
  const d = dayBounds(day);
  const w = weekBounds(day);
  const dailyUsed = await countQuota(db, actor.userId, d.from, d.to);
  const weeklyUsed = await countQuota(db, actor.userId, w.from, w.to);

  let blockedReason: string | null = null;
  try {
    assertCanBook(actor);
  } catch (err) {
    blockedReason = err instanceof AppError ? err.message : "You can't book right now.";
  }
  return {
    settings: s,
    rooms: roomRows,
    windows: windowRows,
    overrides: overrideRows,
    bands: myBands,
    quota: {
      date: day,
      dailyUsed,
      dailyLimit: s.dailyLimit,
      dailyRemaining: Math.max(0, s.dailyLimit - dailyUsed),
      weeklyUsed,
      weeklyLimit: s.weeklyLimit,
      weeklyRemaining: Math.max(0, s.weeklyLimit - weeklyUsed),
    },
    earliestStart: new Date(now.getTime() + s.minNoticeMinutes * MIN),
    latestDate: addDays(todayLocal(now), s.maxAdvanceDays),
    canBook: blockedReason === null,
    blockedReason,
    canManage: can(actor, "bookings.manage"),
  };
}

export type RoomStatus = {
  room: { id: string; name: string; location: string | null; capacity: number };
  state: "in_session" | "blocked" | "free" | "closed";
  current: { id: string; title: string; bandName: string | null; bookedBy: string; startsAt: Date; endsAt: Date } | null;
  block: { reason: string; endsAt: Date } | null;
  next: { id: string; title: string; bandName: string | null; startsAt: Date; endsAt: Date } | null;
  /** When `free`: until when (next booking / block / closing time). */
  freeUntil: Date | null;
};

/** Live room status for dashboards. Names are for internal (member/admin) dashboards. */
export async function getRoomStatusNow(db: Executor, now: Date = new Date()): Promise<RoomStatus[]> {
  const active = await db.select().from(rooms).where(eq(rooms.isActive, true)).orderBy(asc(rooms.createdAt));
  const out: RoomStatus[] = [];
  for (const room of active) {
    const upcoming = await db
      .select({
        id: bookings.id,
        title: bookings.title,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        bandName: bands.name,
        bookedBy: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      })
      .from(bookings)
      .innerJoin(users, eq(users.id, bookings.requestedBy))
      .leftJoin(userProfiles, eq(userProfiles.userId, bookings.requestedBy))
      .leftJoin(bands, eq(bands.id, bookings.bandId))
      .where(and(eq(bookings.roomId, room.id), eq(bookings.status, "confirmed"), gt(bookings.endsAt, now)))
      .orderBy(asc(bookings.startsAt))
      .limit(2);
    const current = upcoming.find((b) => b.startsAt <= now) ?? null;
    const next = upcoming.find((b) => b.startsAt > now) ?? null;
    const [block] = await db
      .select({ reason: roomBlocks.reason, startsAt: roomBlocks.startsAt, endsAt: roomBlocks.endsAt })
      .from(roomBlocks)
      .where(and(eq(roomBlocks.roomId, room.id), isNull(roomBlocks.cancelledAt), gt(roomBlocks.endsAt, now)))
      .orderBy(asc(roomBlocks.startsAt))
      .limit(1);
    const blockedNow = block && block.startsAt <= now ? block : null;

    const windows = await roomWindows(db, room.id);
    const overrides = await roomOverrides(db, room.id, {
      fromDate: addDays(todayLocal(now), -1),
      toDate: addDays(todayLocal(now), 3),
    });
    const openNow = fitsAvailability(now, new Date(now.getTime() + MIN), windows, overrides);
    let state: RoomStatus["state"] = "free";
    if (current) state = "in_session";
    else if (blockedNow) state = "blocked";
    else if (!openNow) state = "closed";

    let freeUntil: Date | null = null;
    if (state === "free") {
      // Walk forward on the 15-minute grid to the end of the open stretch (handles
      // windows that continue past midnight). IST's offset is a multiple of 15 minutes.
      const step = 15 * MIN;
      let cursor = new Date(Math.floor(now.getTime() / step) * step);
      const limit = now.getTime() + 2 * 86_400_000;
      while (cursor.getTime() < limit && fitsAvailability(cursor, new Date(cursor.getTime() + step), windows, overrides)) {
        cursor = new Date(cursor.getTime() + step);
      }
      const closing = cursor;
      const candidates = [closing, next?.startsAt, block && block.startsAt > now ? block.startsAt : undefined].filter(
        (d): d is Date => d instanceof Date && d > now,
      );
      freeUntil = candidates.length ? new Date(Math.min(...candidates.map((d) => d.getTime()))) : null;
    }
    out.push({
      room: { id: room.id, name: room.name, location: room.location, capacity: room.capacity },
      state,
      current: current
        ? { id: current.id, title: current.title, bandName: current.bandName, bookedBy: current.bookedBy, startsAt: current.startsAt, endsAt: current.endsAt }
        : null,
      block: blockedNow ? { reason: blockedNow.reason, endsAt: blockedNow.endsAt } : null,
      next: next ? { id: next.id, title: next.title, bandName: next.bandName, startsAt: next.startsAt, endsAt: next.endsAt } : null,
      freeUntil,
    });
  }
  return out;
}
