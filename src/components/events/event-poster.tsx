import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import type { EventSummary } from "@/server/services/events";
import { Equalizer, Vinyl } from "@/components/music/art";
import { formatDayLong, formatTime } from "@/lib/time";
import { Countdown } from "./countdown";
import { RsvpButtons } from "./rsvp-buttons";
import { EVENT_TYPE_LABELS } from "./labels";

/** Full-bleed gig poster for the next big event. */
export function EventPoster({ event, href = true }: { event: EventSummary; href?: boolean }) {
  const canRsvp = event.status === "published" && event.registrationOpen && event.endsAt > new Date();
  return (
    <section
      className="grain relative isolate overflow-hidden rounded-[1.75rem] p-5 text-white sm:p-8"
      style={{
        background: `radial-gradient(120% 90% at 100% 0%, ${event.accentColor} 0%, color-mix(in oklab, ${event.accentColor} 35%, #0b0b0a) 45%, #0b0b0a 100%)`,
      }}
    >
      <Vinyl className="pointer-events-none absolute -right-20 -top-16 -z-10 w-72 opacity-40 sm:-right-10 sm:w-96" label={event.accentColor} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-24 bg-gradient-to-t from-black/60 to-transparent" />
      <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-white/80">
        <Equalizer bars={4} className="h-3" /> Next up · {EVENT_TYPE_LABELS[event.type]}
      </p>
      <h2 className="mt-4 max-w-2xl font-display text-[2.4rem] font-bold uppercase leading-[0.92] tracking-[-0.04em] sm:text-6xl">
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
      <Countdown startsAt={event.startsAt.toISOString()} endsAt={event.endsAt.toISOString()} className="mt-6" />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        {canRsvp ? (
          <RsvpButtons eventId={event.id} initial={event.myRsvp} full={event.seatsLeft === 0} className="sm:w-80" />
        ) : null}
        {href ? (
          <Link
            href={`/events/${event.slug}`}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-white/10 px-5 text-sm font-semibold backdrop-blur transition hover:bg-white/20"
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
