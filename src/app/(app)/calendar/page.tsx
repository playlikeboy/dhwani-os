import type { Metadata } from "next";
import { db } from "@/db";
import { PageHeader } from "@/components/ui/primitives";
import { CalendarApp } from "@/components/calendar/calendar-app";
import { CAL_VIEWS, rangeInstants, type CalView } from "@/components/calendar/types";
import { loadBookingFormContext } from "@/components/bookings/server-context";
import { getSchedule } from "@/server/services/bookings";
import { getCalendarEvents } from "@/server/services/events";
import { meetingsAsCalendarEvents } from "@/server/services/meetings";
import { requireMember } from "@/server/session";
import { todayLocal, type LocalDate } from "@/lib/time";

export const metadata: Metadata = { title: "Room calendar" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const actor = await requireMember();
  const sp = await searchParams;
  const explicitView = CAL_VIEWS.includes(sp.view as CalView);
  const view: CalView = explicitView ? (sp.view as CalView) : "week";
  const date: LocalDate = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayLocal();
  const range = rangeInstants(view, date);
  const [ctx, schedule, events, meetings] = await Promise.all([
    loadBookingFormContext(actor),
    getSchedule(db, actor, range),
    getCalendarEvents(db, range),
    meetingsAsCalendarEvents(db, actor, range),
  ]);
  return (
    <>
      <PageHeader
        eyebrow="// side a · the jam room"
        title="Room calendar"
        description="Live availability for the music room. Pick free time and it’s yours."
        className="!mb-5"
      />
      <CalendarApp
        initialView={view}
        explicitView={explicitView}
        initialDate={date}
        initialData={{ ...schedule, events: [...events, ...meetings] }}
        ctx={ctx}
        userName={actor.displayName}
        serverNow={new Date().toISOString()}
      />
    </>
  );
}
