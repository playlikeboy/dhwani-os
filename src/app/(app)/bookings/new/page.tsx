import type { Metadata } from "next";
import { db } from "@/db";
import { PageHeader } from "@/components/ui/primitives";
import { NewBookingFlow } from "@/components/bookings/new-booking-flow";
import { loadBookingFormContext } from "@/components/bookings/server-context";
import { getSchedule } from "@/server/services/bookings";
import { requireMember } from "@/server/session";
import { addDays, fromLocal, parseHm, todayLocal, type LocalDate } from "@/lib/time";

export const metadata: Metadata = { title: "Book the room" };

const isDate = (s?: string): s is LocalDate => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
function hm(s?: string) {
  if (!s) return undefined;
  try {
    return parseHm(s);
  } catch {
    return undefined;
  }
}

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; start?: string; end?: string; band?: string }>;
}) {
  const actor = await requireMember();
  const sp = await searchParams;
  const ctx = await loadBookingFormContext(actor, isDate(sp.date) ? sp.date : undefined);
  const today = todayLocal();
  const schedule = await getSchedule(db, actor, {
    from: fromLocal(today, 0),
    to: fromLocal(addDays(ctx.latestDate, 2), 0),
  });
  const date = isDate(sp.date) ? sp.date : undefined;
  const s = hm(sp.start);
  const e = hm(sp.end);
  const start = date && s !== undefined ? fromLocal(date, s) : undefined;
  let end = date && e !== undefined ? fromLocal(date, e) : undefined;
  if (start && end && end <= start) end = new Date(end.getTime() + 86_400_000); // ends next day
  return (
    <>
      <PageHeader
        eyebrow="// track 02 · reserve"
        title="Book the room"
        description="Pick a day, tap a free time, and you’re on the schedule."
      />
      <NewBookingFlow
        ctx={ctx}
        initialSchedule={{ ...schedule, events: [] }}
        userName={actor.displayName}
        prefill={{ date, start, end, bandId: sp.band ?? null }}
      />
    </>
  );
}
