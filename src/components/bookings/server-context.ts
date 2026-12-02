import "server-only";
import { db } from "@/db";
import type { Actor } from "@/server/actor";
import { getBookingContext } from "@/server/services/bookings";
import type { LocalDate } from "@/lib/time";
import type { BookingFormContext } from "./booking-form";

/** Build the serialisable booking-form context (first active room; never the check-in code). */
export async function loadBookingFormContext(actor: Actor, date?: LocalDate): Promise<BookingFormContext> {
  const c = await getBookingContext(db, actor, date);
  const room = c.rooms[0] ?? null;
  return {
    rules: c.settings,
    bands: c.bands.map((b) => ({ id: b.id, name: b.name, slug: b.slug, role: b.role, accentColor: b.accentColor })),
    quota: c.quota,
    canBook: c.canBook && room !== null,
    blockedReason: room === null ? "The music room isn’t open for bookings right now." : c.blockedReason,
    canManage: c.canManage,
    windows: room
      ? c.windows.filter((w) => w.roomId === room.id).map((w) => ({ weekday: w.weekday, startMinute: w.startMinute, endMinute: w.endMinute }))
      : [],
    overrides: room
      ? c.overrides
          .filter((o) => o.roomId === room.id)
          .map((o) => ({
            id: o.id,
            startDate: o.startDate,
            endDate: o.endDate,
            startMinute: o.startMinute,
            endMinute: o.endMinute,
            title: o.title,
            kind: o.kind,
          }))
      : [],
    latestDate: c.latestDate,
    roomId: room?.id ?? null,
    roomName: room ? `${room.name}${room.location ? ` · ${room.location}` : ""}` : null,
  };
}
