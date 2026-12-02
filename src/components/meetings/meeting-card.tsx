import Link from "next/link";
import { ArrowUpRight, MapPin, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/primitives";
import { DateBlock } from "@/components/events/date-block";
import { formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { MeetingType } from "@/lib/validation/meeting";
import { MEETING_STATUS_TONE, MEETING_TYPE_ACCENT, MEETING_TYPE_LABELS, RSVP_LABELS } from "./labels";

export type MeetingCardData = {
  id: string;
  title: string;
  type: MeetingType;
  status: "draft" | "scheduled" | "cancelled" | "completed";
  location: string;
  startsAt: string;
  endsAt: string;
  myRsvp: "going" | "maybe" | "not_going" | null;
  required: boolean;
  counts: { going: number; maybe: number; notGoing: number; invited: number };
};

/** Ticket-style row used on /meetings, /admin/meetings and the dashboard. */
export function MeetingCard({ m, href, admin }: { m: MeetingCardData; href: string; admin?: boolean }) {
  const start = new Date(m.startsAt);
  const accent = MEETING_TYPE_ACCENT[m.type];
  const cancelled = m.status === "cancelled";
  return (
    <Link
      href={href}
      className={cn(
        "card group relative flex items-center gap-3 overflow-hidden p-3 transition-transform hover:-translate-y-0.5 sm:gap-4 sm:p-4",
        cancelled && "opacity-70",
      )}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: accent }} />
      <DateBlock date={start} accent={accent} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={cn("truncate font-semibold", cancelled && "line-through")}>{m.title}</span>
          {m.required && !cancelled ? (
            <Badge tone="coral" className="gap-1 px-2 text-[10px] uppercase tracking-wide">
              <ShieldAlert className="size-3" /> Required
            </Badge>
          ) : null}
          {admin || m.status !== "scheduled" ? (
            <Badge tone={MEETING_STATUS_TONE[m.status]} className="px-2 text-[10px] uppercase tracking-wide">
              {m.status}
            </Badge>
          ) : null}
        </span>
        <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-ink-3">
          {MEETING_TYPE_LABELS[m.type]} · {formatTime(start)} · <MapPin className="size-3 shrink-0" />
          <span className="truncate">{m.location}</span>
        </span>
        {admin ? (
          <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 whitespace-nowrap font-mono text-[11px] text-ink-3 [&>span]:whitespace-nowrap">
            <span className="text-lime-text">{m.counts.going} going</span>
            <span>{m.counts.maybe} maybe</span>
            <span>{m.counts.notGoing} no</span>
            <span>/ {m.counts.invited} invited</span>
          </span>
        ) : null}
      </span>
      {!admin && m.myRsvp ? (
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
            m.myRsvp === "going" ? "bg-lime text-lime-ink" : m.myRsvp === "maybe" ? "bg-amber/20 text-amber" : "bg-surface-2 text-ink-3",
          )}
        >
          {RSVP_LABELS[m.myRsvp]}
        </span>
      ) : (
        <ArrowUpRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      )}
    </Link>
  );
}

export function toCardData(m: {
  id: string;
  title: string;
  type: MeetingType;
  status: MeetingCardData["status"];
  location: string;
  startsAt: Date;
  endsAt: Date;
  myRsvp: MeetingCardData["myRsvp"];
  required: boolean;
  counts: MeetingCardData["counts"];
}): MeetingCardData {
  return { ...m, startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString() };
}
