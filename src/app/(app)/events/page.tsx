import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { db } from "@/db";
import { listEvents, listMyEvents } from "@/server/services/events";
import { requireMember } from "@/server/session";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { Cassette, FloatingNotes } from "@/components/music/art";
import { EventPoster } from "@/components/events/event-poster";
import { EventTicket } from "@/components/events/event-card";
import { EventTypeFilter } from "@/components/events/type-filter";
import { DateBlock } from "@/components/events/date-block";
import { EVENT_TYPES, type EventTypeKey } from "@/components/events/labels";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const actor = await requireMember();
  const sp = await searchParams;
  const type = (EVENT_TYPES as string[]).includes(sp.type ?? "") ? (sp.type as EventTypeKey) : undefined;
  const [upcoming, past, mine] = await Promise.all([
    listEvents(db, actor, { scope: "upcoming", type }),
    listEvents(db, actor, { scope: "past", type }),
    listMyEvents(db, actor.userId, { upcomingOnly: true }),
  ]);
  const live = upcoming.filter((e) => e.status === "published");
  const [hero, ...rest] = live;
  const drafts = upcoming.filter((e) => e.status === "draft");

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// gigs · jams · workshops"
        title="Events"
        description="Everything happening on and off the Dhwani stage. RSVP in one tap."
        actions={
          actor.permissions.has("events.manage") ? (
            <Button asChild variant="outline">
              <Link href="/admin/events">Manage events</Link>
            </Button>
          ) : null
        }
      />
      <Suspense>
        <EventTypeFilter />
      </Suspense>

      {hero ? (
        <EventPoster event={hero} />
      ) : (
        <div className="card flex flex-col items-center gap-4 px-6 py-12 text-center">
          <Cassette className="w-48" title="COMING SOON" />
          <h2 className="text-2xl font-semibold">No upcoming events{type ? " of this type" : ""}</h2>
          <p className="max-w-sm text-sm text-ink-2">The next jam is being cooked up. You’ll get a notification the moment it’s announced.</p>
        </div>
      )}

      {mine.length > 0 ? (
        <section>
          <p className="label-mono mb-3">// my events</p>
          <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:px-0">
            {mine.map((e) => (
              <li key={e.id} className="shrink-0">
                <Link
                  href={`/events/${e.slug}`}
                  className="flex w-64 items-center gap-3 rounded-2xl border border-line bg-surface p-3 transition-transform hover:-translate-y-0.5"
                >
                  <DateBlock date={e.startsAt} accent={e.accentColor} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{e.title}</span>
                    <span className="text-xs capitalize text-lime-text">{e.teamRole ?? e.rsvp ?? ""}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {rest.length > 0 || drafts.length > 0 ? (
        <section>
          <h2 className="mb-4 text-2xl font-semibold">Coming up</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {[...rest, ...drafts].map((e) => (
              <EventTicket key={e.id} event={e} />
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-4 text-2xl font-semibold">Past shows</h2>
        {past.length === 0 ? (
          <EmptyState art={<FloatingNotes className="w-32" />} title="No history yet" description="Past events and their lineups live here." />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {past.slice(0, 12).map((e) => (
              <EventTicket key={e.id} event={e} past />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
