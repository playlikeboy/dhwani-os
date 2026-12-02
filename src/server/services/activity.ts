/**
 * Activity recording. The contribution graph is fed ONLY from here:
 * verified attendance (check-in or admin confirmation), event participation and
 * admin-approved contributions. Creating or holding a reservation records nothing.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { bandActivities, bookingAttendance, bookings, memberActivities } from "@/db/schema";
import { localDateOf } from "@/lib/time";
import { getSettings } from "../settings";

type BookingRow = typeof bookings.$inferSelect;

/** Record that `userId` actually attended `booking`. Idempotent. Call inside a transaction. */
export async function recordBookingAttendance(
  tx: Executor,
  booking: BookingRow,
  userId: string,
  method: "check_in" | "admin",
  recordedBy: string,
): Promise<{ created: boolean }> {
  const inserted = await tx
    .insert(bookingAttendance)
    .values({ bookingId: booking.id, userId, method, recordedBy })
    .onConflictDoNothing()
    .returning({ userId: bookingAttendance.userId });
  if (inserted.length === 0) return { created: false };

  const minutes = Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000);
  const settings = await getSettings(tx);
  if (minutes >= settings.activity.minCountedMinutes) {
    await tx
      .insert(memberActivities)
      .values({
        userId,
        type: booking.type === "band" ? "band_rehearsal" : "individual_session",
        occurredOn: localDateOf(booking.startsAt),
        occurredAt: booking.startsAt,
        durationMinutes: minutes,
        bookingId: booking.id,
        bandId: booking.bandId,
        description: booking.title,
        verifiedBy: recordedBy,
      })
      .onConflictDoNothing();
    if (booking.bandId) await syncBandActivity(tx, booking, minutes);
  }
  return { created: true };
}

/** Undo a mistaken attendance mark. The audit log keeps the trail. */
export async function removeBookingAttendance(tx: Executor, booking: BookingRow, userId: string): Promise<void> {
  await tx
    .delete(bookingAttendance)
    .where(and(eq(bookingAttendance.bookingId, booking.id), eq(bookingAttendance.userId, userId)));
  await tx
    .delete(memberActivities)
    .where(and(eq(memberActivities.bookingId, booking.id), eq(memberActivities.userId, userId)));
  if (booking.bandId) {
    const minutes = Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000);
    await syncBandActivity(tx, booking, minutes);
  }
}

async function syncBandActivity(tx: Executor, booking: BookingRow, minutes: number) {
  if (!booking.bandId) return;
  const [{ n } = { n: 0 }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(bookingAttendance)
    .where(eq(bookingAttendance.bookingId, booking.id));
  if (n === 0) {
    await tx
      .delete(bandActivities)
      .where(and(eq(bandActivities.bandId, booking.bandId), eq(bandActivities.bookingId, booking.id)));
    return;
  }
  await tx
    .insert(bandActivities)
    .values({
      bandId: booking.bandId,
      type: "band_rehearsal",
      occurredOn: localDateOf(booking.startsAt),
      occurredAt: booking.startsAt,
      durationMinutes: minutes,
      attendees: n,
      bookingId: booking.id,
      description: booking.title,
    })
    .onConflictDoUpdate({
      target: [bandActivities.bandId, bandActivities.bookingId],
      targetWhere: sql`${bandActivities.bookingId} IS NOT NULL`,
      set: { attendees: n },
    });
}

/** Event participation / performance / approved contribution. Idempotent per (user, event, type). */
export async function recordEventActivity(
  tx: Executor,
  input: {
    userId: string;
    eventId: string;
    type: "event_participation" | "performance";
    occurredAt: Date;
    durationMinutes: number;
    description: string;
    bandId?: string | null;
    verifiedBy: string;
  },
) {
  await tx
    .insert(memberActivities)
    .values({
      userId: input.userId,
      type: input.type,
      occurredOn: localDateOf(input.occurredAt),
      occurredAt: input.occurredAt,
      durationMinutes: input.durationMinutes,
      eventId: input.eventId,
      bandId: input.bandId ?? null,
      description: input.description,
      verifiedBy: input.verifiedBy,
    })
    .onConflictDoNothing();
}

export async function removeEventActivity(tx: Executor, userId: string, eventId: string) {
  await tx.delete(memberActivities).where(and(eq(memberActivities.userId, userId), eq(memberActivities.eventId, eventId)));
}
