"use server";
import { and, asc, eq, ilike, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { clubMemberships, userProfiles, users } from "@/db/schema";
import { todayLocal, type LocalDate } from "@/lib/time";
import type { OpenOverrideKind } from "@/lib/validation/booking";
import { run } from "../action";
import { assertActiveMember } from "../actor";
import { invalid } from "../errors";
import {
  cancelBooking,
  checkIn,
  checkInByCode,
  createBooking,
  decideBooking,
  getBookingContext,
  getNextAvailable,
  getSchedule,
  markCompleted,
  markNoShow,
  modifyBooking,
  setAttendance,
} from "../services/bookings";
import { getCalendarEvents } from "../services/events";
import { meetingsAsCalendarEvents } from "../services/meetings";
import {
  cancelRoomBlock,
  createOpenOverride,
  createRoomBlock,
  deleteOpenOverride,
  rotateCheckInCode,
  seedBitMesraCalendar,
  setWeeklyAvailability,
  updateRoom,
} from "../services/rooms";

const BOOKING_PATHS = ["/calendar", "/bookings", "/dashboard", "/admin/bookings"];

/* ───────────────────────────── member mutations ───────────────────────────── */

export async function createBookingAction(input: unknown) {
  return run(
    async (actor) => {
      const b = await createBooking(db, actor, input);
      return { id: b.id, status: b.status, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt };
    },
    { limit: { name: "booking-create", max: 20, windowSeconds: 600 }, revalidate: BOOKING_PATHS },
  );
}

export async function cancelBookingAction(bookingId: string, reason?: string | null) {
  return run(
    async (actor) => {
      const b = await cancelBooking(db, actor, bookingId, reason ?? null);
      return { id: b.id, status: b.status };
    },
    { limit: { name: "booking-cancel", max: 30, windowSeconds: 600 }, revalidate: BOOKING_PATHS, message: "Booking cancelled" },
  );
}

export async function checkInAction(bookingId: string, code: string) {
  return run(
    async (actor) => {
      const r = await checkIn(db, actor, bookingId, code);
      return { id: r.booking.id, title: r.booking.title, alreadyCheckedIn: r.alreadyCheckedIn };
    },
    { limit: { name: "check-in", max: 20, windowSeconds: 600 }, revalidate: BOOKING_PATHS },
  );
}

export async function checkInByCodeAction(code: string) {
  return run(
    async (actor) => {
      const r = await checkInByCode(db, actor, code);
      return {
        id: r.booking.id,
        title: r.booking.title,
        startsAt: r.booking.startsAt,
        endsAt: r.booking.endsAt,
        alreadyCheckedIn: r.alreadyCheckedIn,
      };
    },
    { limit: { name: "check-in", max: 20, windowSeconds: 600 }, revalidate: BOOKING_PATHS },
  );
}

/* ───────────────────────────── admin mutations ───────────────────────────── */

export async function decideBookingAction(bookingId: string, decision: "approve" | "decline", reason?: string | null) {
  return run(
    async (actor) => {
      const b = await decideBooking(db, actor, bookingId, decision, reason ?? null);
      return { id: b.id, status: b.status };
    },
    { revalidate: BOOKING_PATHS, message: decision === "approve" ? "Booking approved" : "Booking declined" },
  );
}

export async function modifyBookingAction(bookingId: string, patch: unknown) {
  return run(
    async (actor) => {
      const b = await modifyBooking(db, actor, bookingId, patch);
      return { id: b.id, status: b.status, startsAt: b.startsAt, endsAt: b.endsAt };
    },
    { revalidate: BOOKING_PATHS, message: "Booking updated" },
  );
}

export async function setAttendanceAction(bookingId: string, userId: string, present: boolean) {
  return run(
    async (actor) => {
      const b = await setAttendance(db, actor, bookingId, userId, present);
      return { id: b.id, status: b.status };
    },
    { revalidate: BOOKING_PATHS },
  );
}

export async function markNoShowAction(bookingId: string) {
  return run(
    async (actor) => {
      const b = await markNoShow(db, actor, bookingId);
      return { id: b.id, status: b.status };
    },
    { revalidate: BOOKING_PATHS, message: "Marked as no-show" },
  );
}

export async function markCompletedAction(bookingId: string) {
  return run(
    async (actor) => {
      const b = await markCompleted(db, actor, bookingId);
      return { id: b.id, status: b.status };
    },
    { revalidate: BOOKING_PATHS, message: "Marked as completed" },
  );
}

/* ───────────────────────────── room admin ───────────────────────────── */

export async function setWeeklyAvailabilityAction(roomId: string, windows: unknown) {
  return run((actor) => setWeeklyAvailability(db, actor, roomId, windows), {
    revalidate: ["/admin/rooms", "/calendar", "/bookings/new"],
    message: "Schedule saved",
  });
}

export async function createRoomBlockAction(input: unknown) {
  return run(
    async (actor) => {
      const r = await createRoomBlock(db, actor, input);
      return { id: r.block.id, cancelledBookings: r.cancelledBookings.length };
    },
    { revalidate: ["/admin/rooms", ...BOOKING_PATHS] },
  );
}

export async function cancelRoomBlockAction(blockId: string) {
  return run(
    async (actor) => {
      await cancelRoomBlock(db, actor, blockId);
    },
    { revalidate: ["/admin/rooms", "/calendar"], message: "Block removed" },
  );
}

export async function rotateCheckInCodeAction(roomId: string) {
  return run((actor) => rotateCheckInCode(db, actor, roomId), {
    revalidate: ["/admin/rooms"],
    message: "New check-in code issued — print the new QR",
  });
}

export async function updateRoomAction(roomId: string, patch: unknown) {
  return run(
    async (actor) => {
      const r = await updateRoom(db, actor, roomId, patch);
      return { id: r.id };
    },
    { revalidate: ["/admin/rooms", "/calendar"], message: "Room updated" },
  );
}

export async function createOpenOverrideAction(input: unknown) {
  return run(
    async (actor) => {
      const o = await createOpenOverride(db, actor, input);
      return { id: o.id, title: o.title, startDate: o.startDate, endDate: o.endDate };
    },
    { revalidate: ["/admin/rooms", "/calendar", "/bookings/new", "/dashboard"], message: "Special open hours saved" },
  );
}

export async function openWholeDayTodayAction(roomId: string, title?: string, kind: OpenOverrideKind = "holiday") {
  return run(
    async (actor) => {
      const today = todayLocal();
      const o = await createOpenOverride(db, actor, {
        roomId,
        startDate: today,
        endDate: today,
        kind,
        title: title?.trim() || "Open all day (Holiday / Event)",
        startMinute: 0,
        endMinute: 1440,
      });
      return { id: o.id, startDate: o.startDate };
    },
    { revalidate: ["/admin/rooms", "/calendar", "/bookings/new", "/dashboard"], message: "Room opened for whole day today" },
  );
}

export async function deleteOpenOverrideAction(overrideId: string) {
  return run(
    async (actor) => {
      await deleteOpenOverride(db, actor, overrideId);
      return { ok: true as const };
    },
    { revalidate: ["/admin/rooms", "/calendar", "/bookings/new", "/dashboard"], message: "Open-day override removed" },
  );
}

export async function seedBitMesraCalendarAction(roomId?: string) {
  return run((actor) => seedBitMesraCalendar(db, actor, roomId), {
    revalidate: ["/admin/rooms", "/calendar", "/bookings/new", "/dashboard"],
    message: "BIT Mesra 2026–2027 academic calendar seeded",
  });
}

/* ───────────────────────────── reads for client navigation ───────────────────────────── */

const rangeSchema = z
  .object({ from: z.coerce.date(), to: z.coerce.date() })
  .refine((r) => r.to > r.from && r.to.getTime() - r.from.getTime() <= 62 * 86_400_000, "Invalid range");

/** Bookings, blocks and published club events for a calendar range (≤ 62 days). */
export async function getScheduleAction(range: { from: string | Date; to: string | Date }) {
  return run(
    async (actor) => {
      const parsed = rangeSchema.safeParse(range);
      if (!parsed.success) throw invalid("Invalid date range.");
      const [schedule, events, meetings] = await Promise.all([
        getSchedule(db, actor, parsed.data),
        getCalendarEvents(db, parsed.data),
        meetingsAsCalendarEvents(db, actor, parsed.data),
      ]);
      return { ...schedule, events: [...events, ...meetings] };
    },
    { limit: { name: "schedule-read", max: 240, windowSeconds: 600 } },
  );
}

export async function getBookingContextAction(date?: LocalDate) {
  return run(async (actor) => {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw invalid("Invalid date.");
    const ctx = await getBookingContext(db, actor, date);
    return { quota: ctx.quota, canBook: ctx.canBook, blockedReason: ctx.blockedReason };
  });
}

export async function getNextAvailableAction(durationMinutes?: number) {
  return run(async (actor) => {
    assertActiveMember(actor);
    return getNextAvailable(db, { durationMinutes, limit: 6 });
  });
}

/** People who may join a session: approved club members only (never outsiders). */
export async function searchBookableMembersAction(q: string) {
  return run(
    async (actor) => {
      assertActiveMember(actor);
      const term = (q ?? "").trim().slice(0, 60);
      const like = `%${term.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      return db
        .select({
          userId: users.id,
          displayName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
          image: sql<string | null>`coalesce(${userProfiles.avatarUrl}, ${users.image})`,
          primaryRole: userProfiles.primaryRole,
          entryYear: userProfiles.entryYear,
        })
        .from(clubMemberships)
        .innerJoin(users, eq(users.id, clubMemberships.userId))
        .innerJoin(userProfiles, eq(userProfiles.userId, clubMemberships.userId))
        .where(
          and(
            eq(clubMemberships.status, "active"),
            ne(users.id, actor.userId),
            sql`NOT EXISTS (
              SELECT 1 FROM moderation_actions ma
              WHERE ma.user_id = ${clubMemberships.userId} AND ma.type = 'suspension' AND ma.reversed_at IS NULL
                AND ma.starts_at <= now() AND (ma.ends_at IS NULL OR ma.ends_at > now())
            )`,
            term ? or(ilike(userProfiles.displayName, like), ilike(userProfiles.fullName, like), ilike(users.name, like)) : undefined,
          ),
        )
        .orderBy(asc(userProfiles.displayName))
        .limit(10);
    },
    { limit: { name: "member-search", max: 120, windowSeconds: 300 } },
  );
}
