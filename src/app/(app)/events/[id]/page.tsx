import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Settings2 } from "lucide-react";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { getEvent, type EventDetail } from "@/server/services/events";
import { requireMember } from "@/server/session";
import { Badge, Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Vinyl, Equalizer } from "@/components/music/art";
import { DateBlock } from "@/components/events/date-block";
import { Countdown } from "@/components/events/countdown";
import { CapacityBar } from "@/components/events/capacity-bar";
import { RsvpButtons } from "@/components/events/rsvp-buttons";
import { Lineup } from "@/components/events/lineup";
import { IcsButton } from "@/components/events/ics-button";
import { EVENT_TYPE_LABELS } from "@/components/events/labels";
import { formatDayLong, formatDuration, formatTime } from "@/lib/time";
import { env } from "@/lib/env";

async function load(id: string): Promise<EventDetail> {
  const actor = await requireMember();
  try {
    return await getEvent(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  try {
    const ev = await load((await params).id);
    return { title: ev.title };
  } catch {
    return { title: "Event" };
  }
}

export default async function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const ev = await load((await params).id);
  const minutes = Math.round((ev.endsAt.getTime() - ev.startsAt.getTime()) / 60000);
  const canRsvp = ev.status === "published" && ev.registrationOpen && !ev.isOver;
  return (
    <div className="space-y-6">
      <Link href="/events" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> Events
      </Link>

      <header
        className="grain relative isolate overflow-hidden rounded-[1.75rem] p-5 text-white sm:p-8"
        style={{
          background: `radial-gradient(130% 100% at 0% 0%, ${ev.accentColor} 0%, color-mix(in oklab, ${ev.accentColor} 30%, #0b0b0a) 50%, #0b0b0a 100%)`,
        }}
      >
        <Vinyl className="pointer-events-none absolute -bottom-24 -right-24 -z-10 w-80 opacity-50" label={ev.accentColor} />
        <div className="flex items-start gap-4 sm:gap-6">
          <DateBlock date={ev.startsAt} accent="rgba(255,255,255,0.92)" size="lg" className="hidden sm:flex" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-white/80">
                <Equalizer bars={3} className="h-3" playing={!ev.isOver} /> {EVENT_TYPE_LABELS[ev.type]}
              </span>
              {ev.status !== "published" ? (
                <Badge tone={ev.status === "cancelled" ? "danger" : ev.status === "draft" ? "amber" : "sage"} className="capitalize">
                  {ev.status}
                </Badge>
              ) : null}
            </div>
            <h1 className="mt-3 font-display text-4xl font-bold uppercase leading-[0.92] tracking-[-0.04em] sm:text-6xl">{ev.title}</h1>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-white/85">
              <span>{formatDayLong(ev.startsAt)}</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-4" /> {formatTime(ev.startsAt)} – {formatTime(ev.endsAt)} · {formatDuration(minutes)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" /> {ev.venue}
              </span>
            </div>
            {!ev.isOver && ev.status === "published" ? (
              <Countdown startsAt={ev.startsAt.toISOString()} endsAt={ev.endsAt.toISOString()} className="mt-6" />
            ) : null}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card className="p-5 sm:p-6">
            <p className="label-mono mb-3">// about</p>
            <div className="whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{ev.description}</div>
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="mb-4 text-2xl font-semibold">Lineup</h2>
            <Lineup participants={ev.participants} />
          </Card>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="space-y-4 p-5">
            <CapacityBar going={ev.goingCount} capacity={ev.capacity} />
            {canRsvp ? (
              <RsvpButtons eventId={ev.id} initial={ev.myRsvp} full={ev.seatsLeft === 0} />
            ) : (
              <p className="rounded-xl bg-surface-2 p-3 text-sm text-ink-2">
                {ev.status === "cancelled"
                  ? "This event was cancelled."
                  : ev.isOver
                    ? "This event has ended."
                    : ev.status === "draft"
                      ? "Draft — not visible to members yet."
                      : "Registration is closed."}
              </p>
            )}
            <p className="text-xs text-ink-3">{ev.interestedCount} interested</p>
            {!ev.isOver ? (
              <IcsButton
                event={{
                  id: ev.id,
                  title: ev.title,
                  description: ev.description,
                  venue: ev.venue,
                  startsAt: ev.startsAt.toISOString(),
                  endsAt: ev.endsAt.toISOString(),
                  url: `${env.appUrl}/events/${ev.slug}`,
                }}
              />
            ) : null}
          </Card>
          {ev.canManage ? (
            <Button asChild variant="outline" className="w-full">
              <Link href={`/admin/events/${ev.id}`}>
                <Settings2 /> Manage this event
              </Link>
            </Button>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
