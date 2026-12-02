import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { EventSummary } from "@/server/services/events";
import { Card, CardHeader, EmptyState, TextLink } from "@/components/ui/primitives";
import { FloatingNotes } from "@/components/music/art";
import { formatTime } from "@/lib/time";
import { DateBlock } from "./date-block";
import { EVENT_TYPE_LABELS } from "./labels";

/** Dashboard card: next three events, compact. Pass listEvents(…, { scope: "upcoming" }). */
export function UpcomingEventsCard({ events, className }: { events: EventSummary[]; className?: string }) {
  const next = events.filter((e) => e.status === "published").slice(0, 3);
  return (
    <Card className={className}>
      <CardHeader eyebrow="// on the calendar" title="Upcoming events" action={<TextLink href="/events">All events</TextLink>} />
      {next.length === 0 ? (
        <EmptyState
          art={<FloatingNotes className="w-32" />}
          title="Quiet stage"
          description="No events announced yet. Jams and gigs will show up here."
          className="py-8"
        />
      ) : (
        <ul className="space-y-1 p-3">
          {next.map((e) => (
            <li key={e.id}>
              <Link
                href={`/events/${e.slug}`}
                className="group flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-surface-2"
              >
                <DateBlock date={e.startsAt} accent={e.accentColor} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{e.title}</span>
                  <span className="block truncate text-xs text-ink-3">
                    {EVENT_TYPE_LABELS[e.type]} · {formatTime(e.startsAt)} · {e.venue}
                  </span>
                </span>
                {e.myRsvp === "going" ? (
                  <span className="rounded-full bg-lime px-2 py-0.5 text-[10px] font-bold uppercase text-lime-ink">Going</span>
                ) : (
                  <ArrowUpRight className="size-4 text-ink-3 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
