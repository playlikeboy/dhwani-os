"use client";
import { dayLong } from "./types";
import Link from "next/link";
import { CalendarX2, Lock, Star, Users } from "lucide-react";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Equalizer } from "@/components/music/art";
import { formatDuration, formatTime, localDateOf, type LocalDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import { occupies, type ScheduleData } from "./types";

type Item =
  | { kind: "booking"; at: Date; end: Date; id: string; title: string; sub: string; mine: boolean; pending: boolean; href: string }
  | { kind: "block"; at: Date; end: Date; id: string; title: string }
  | { kind: "event"; at: Date; end: Date; id: string; title: string; sub: string; href: string; color: string; meeting?: boolean };

export function AgendaView({ data, from, now }: { data: ScheduleData; from: LocalDate; now: Date }) {
  const items: Item[] = [
    ...data.bookings
      .filter((b) => occupies(b) && b.endsAt > now && localDateOf(b.endsAt) >= from)
      .map((b) => ({
        kind: "booking" as const,
        at: b.startsAt,
        end: b.endsAt,
        id: b.id,
        title: b.title,
        sub: b.bandName ?? b.bookedBy,
        mine: b.isMine || b.isParticipant,
        pending: b.status === "pending",
        href: `/bookings/${b.id}`,
      })),
    ...data.blocks.filter((b) => b.endsAt > now).map((b) => ({ kind: "block" as const, at: b.startsAt, end: b.endsAt, id: b.id, title: b.reason })),
    ...data.events
      .filter((e) => e.endsAt > now)
      .map((e) => ({
        kind: "event" as const,
        at: e.startsAt,
        end: e.endsAt,
        id: e.id,
        title: e.title,
        sub: e.venue,
        href: e.href ?? `/events/${e.slug}`,
        color: e.accentColor,
        meeting: e.kind === "meeting",
      })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  if (items.length === 0) {
    return (
      <EmptyState
        className="card"
        art={<CalendarX2 className="size-12" />}
        title="Wide open"
        description="Nothing booked in the next two weeks. Grab the room before someone else does."
      />
    );
  }
  const groups = new Map<string, Item[]>();
  for (const it of items) {
    const k = localDateOf(it.at);
    groups.set(k, [...(groups.get(k) ?? []), it]);
  }
  return (
    <div className="space-y-6">
      {[...groups.entries()].map(([day, list]) => (
        <section key={day}>
          <h3 className="label-mono sticky top-0 z-10 mb-2 bg-bg/90 py-1 backdrop-blur">{dayLong(list[0]!.at)}</h3>
          <ul className="space-y-2">
            {list.map((it) => {
              const live = it.at <= now && it.end > now;
              const body = (
                <div
                  className={cn(
                    "card flex items-center gap-3 p-3 transition-transform duration-150 hover:-translate-y-0.5",
                    it.kind === "booking" && it.mine && "border-lime-text/50",
                  )}
                >
                  <div className="w-16 shrink-0 text-right">
                    <p className="font-display text-sm font-semibold tabular-nums">{formatTime(it.at)}</p>
                    <p className="text-[11px] text-ink-3">{formatDuration(Math.round((it.end.getTime() - it.at.getTime()) / 60000))}</p>
                  </div>
                  <span
                    className={cn(
                      "h-10 w-1 shrink-0 rounded-full",
                      it.kind === "block" ? "bg-coral" : it.kind === "event" ? "" : it.kind === "booking" && it.pending ? "bg-amber" : it.kind === "booking" && it.mine ? "bg-lime" : "bg-line-strong",
                    )}
                    style={it.kind === "event" ? { background: it.color } : undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate font-semibold">
                      {it.kind === "event" ? (
                        it.meeting ? <Users className="size-3.5" style={{ color: it.color }} /> : <Star className="size-3.5 text-coral" />
                      ) : null}
                      {it.kind === "block" ? <Lock className="size-3.5 text-coral" /> : null}
                      <span className="truncate">{it.kind === "block" ? `Room blocked — ${it.title}` : it.title}</span>
                    </p>
                    {"sub" in it ? <p className="truncate text-xs text-ink-3">{it.sub}</p> : null}
                  </div>
                  {live ? (
                    <Badge tone="lime">
                      <Equalizer bars={3} className="h-2.5" /> Live
                    </Badge>
                  ) : it.kind === "booking" && it.pending ? (
                    <Badge tone="amber">Pending</Badge>
                  ) : it.kind === "booking" && it.mine ? (
                    <Badge tone="solid">You</Badge>
                  ) : null}
                </div>
              );
              return <li key={`${it.kind}-${it.id}`}>{"href" in it ? <Link href={it.href}>{body}</Link> : body}</li>;
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
