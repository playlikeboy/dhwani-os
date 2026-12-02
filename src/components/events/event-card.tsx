import Link from "next/link";
import { MapPin, Users } from "lucide-react";
import type { EventSummary } from "@/server/services/events";
import { Badge } from "@/components/ui/primitives";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { DateBlock } from "./date-block";
import { RsvpButtons } from "./rsvp-buttons";
import { EVENT_TYPE_EMOJILESS_TAG } from "./labels";

/**
 * Ticket-stub card: date stub on the left, perforated edge, details on the right.
 */
export function EventTicket({ event, past, className }: { event: EventSummary; past?: boolean; className?: string }) {
  const full = event.seatsLeft === 0;
  const canRsvp = !past && event.status === "published" && event.registrationOpen;
  return (
    <article
      className={cn(
        "group relative flex overflow-hidden rounded-[1.35rem] border border-line bg-surface shadow-[var(--shadow)] transition-transform duration-300 hover:-translate-y-0.5",
        past && "opacity-80",
        className,
      )}
    >
      {/* stub */}
      <div
        className="relative flex w-24 shrink-0 flex-col items-center justify-center gap-2 p-3 sm:w-28"
        style={{ background: `linear-gradient(160deg, ${event.accentColor}, color-mix(in oklab, ${event.accentColor} 55%, #0b0b0a))` }}
      >
        <DateBlock date={event.startsAt} accent="rgba(255,255,255,0.9)" size="sm" />
        <span className="font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-black/70">
          {EVENT_TYPE_EMOJILESS_TAG[event.type]}
        </span>
      </div>
      {/* perforation */}
      <div className="relative w-0">
        <span className="absolute -left-2.5 -top-2.5 size-5 rounded-full border border-line bg-bg" />
        <span className="absolute -bottom-2.5 -left-2.5 size-5 rounded-full border border-line bg-bg" />
        <span className="absolute inset-y-3 left-0 border-l-2 border-dashed border-line-strong/60" />
      </div>
      {/* body */}
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-4 pl-5">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/events/${event.slug}`} className="min-w-0 after:absolute after:inset-0 after:content-['']">
            <h3 className="line-clamp-2 font-display text-lg font-semibold leading-tight">{event.title}</h3>
          </Link>
          {event.status === "cancelled" ? (
            <Badge tone="danger">Cancelled</Badge>
          ) : event.myRsvp === "going" ? (
            <Badge tone="solid">Going</Badge>
          ) : event.status === "draft" ? (
            <Badge tone="amber">Draft</Badge>
          ) : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
          <span>
            {formatTime(event.startsAt)} – {formatTime(event.endsAt)}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3" /> {event.venue}
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="size-3" /> {event.goingCount} going
            {event.seatsLeft !== null && !past ? ` · ${event.seatsLeft} left` : ""}
          </span>
        </p>
        {canRsvp ? (
          <div className="relative z-10 mt-auto pt-1">
            <RsvpButtons eventId={event.id} initial={event.myRsvp} full={full} size="sm" />
          </div>
        ) : null}
      </div>
    </article>
  );
}
