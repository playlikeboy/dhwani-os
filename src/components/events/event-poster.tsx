import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import type { EventSummary } from "@/server/services/events";
import { formatDayLong, formatTime } from "@/lib/time";
import { Countdown } from "./countdown";
import { RsvpButtons } from "./rsvp-buttons";
import { EVENT_TYPE_LABELS } from "./labels";

/** Full-bleed gig poster for the next big event. */
export function EventPoster({ event, href = true }: { event: EventSummary; href?: boolean }) {
  const canRsvp = event.status === "published" && event.registrationOpen && event.endsAt > new Date();
  return (
    <section
      className="relative isolate overflow-hidden rounded-2xl p-5 text-white sm:p-8"
      style={{
        background: `linear-gradient(160deg, color-mix(in oklab, ${event.accentColor} 55%, #0b0b0a) 0%, color-mix(in oklab, ${event.accentColor} 18%, #0b0b0a) 100%)`,
      }}
    >
      <p className="text-sm font-medium text-white/75">Next up · {EVENT_TYPE_LABELS[event.type]}</p>
      <h2 className="mt-2 max-w-2xl text-balance font-display text-3xl font-semibold leading-[1.05] tracking-[-0.025em] sm:text-5xl">
        {event.title}
      </h2>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/80">
        <span>{formatDayLong(event.startsAt)}</span>
        <span>
          {formatTime(event.startsAt)} – {formatTime(event.endsAt)}
        </span>
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5" /> {event.venue}
        </span>
      </p>
      <Countdown startsAt={event.startsAt.toISOString()} endsAt={event.endsAt.toISOString()} className="mt-4" />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        {canRsvp ? (
          <RsvpButtons eventId={event.id} initial={event.myRsvp} full={event.seatsLeft === 0} className="sm:w-80" />
        ) : null}
        {href ? (
          <Link
            href={`/events/${event.slug}`}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-white/12 px-5 text-sm font-semibold transition hover:bg-white/20"
          >
            Lineup & details <ArrowUpRight className="size-4" />
          </Link>
        ) : null}
        <span className="text-xs text-white/60 sm:ml-auto">
          {event.goingCount} going · {event.interestedCount} interested
        </span>
      </div>
    </section>
  );
}
