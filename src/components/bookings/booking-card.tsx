import Link from "next/link";
import { Check, ChevronRight, Clock, Guitar, User, Users } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/primitives";
import { Equalizer } from "@/components/music/art";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/validation/booking";
import { formatDay, formatDuration, formatTime, relativeTime, toLocalParts } from "@/lib/time";
import { cn } from "@/lib/utils";

export const STATUS_TONE: Record<BookingStatus, BadgeTone> = {
  pending: "amber",
  confirmed: "lime",
  completed: "sage",
  cancelled: "neutral",
  declined: "danger",
  no_show: "coral",
};

export function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {BOOKING_STATUS_LABELS[status]}
    </Badge>
  );
}

export type BookingCardData = {
  id: string;
  title: string;
  type: "individual" | "band";
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  bandName: string | null;
  participantCount: number;
  attended?: boolean;
  isRequester?: boolean;
  cancelReason?: string | null;
};

export function BookingCard({ b, now = new Date() }: { b: BookingCardData; now?: Date }) {
  const live = b.status === "confirmed" && b.startsAt <= now && b.endsAt > now;
  const minutes = Math.round((b.endsAt.getTime() - b.startsAt.getTime()) / 60000);
  const day = toLocalParts(b.startsAt);
  const MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  return (
    <Link
      href={`/bookings/${b.id}`}
      className={cn(
        "card group flex items-center gap-4 p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong sm:p-4",
        live && "border-lime-text/60 glow-lime",
      )}
    >
      <div
        className={cn(
          "flex w-14 shrink-0 flex-col items-center rounded-2xl py-2",
          live ? "bg-lime text-lime-ink" : b.status === "cancelled" || b.status === "declined" ? "bg-surface-2 text-ink-3" : "bg-ink text-bg",
        )}
      >
        <span className="text-[10px] font-semibold tracking-widest opacity-70">{MON[day.month - 1]}</span>
        <span className="font-display text-2xl font-semibold leading-none tabular-nums">{day.day}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className={cn("truncate font-semibold", (b.status === "cancelled" || b.status === "declined") && "line-through decoration-ink-3")}>
            {b.title}
          </p>
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
          <span className="flex items-center gap-1">
            <Clock className="size-3" /> {formatDay(b.startsAt)} · {formatTime(b.startsAt)} · {formatDuration(minutes)}
          </span>
          <span className="flex items-center gap-1">
            {b.type === "band" ? <Guitar className="size-3" /> : b.participantCount > 1 ? <Users className="size-3" /> : <User className="size-3" />}
            {b.bandName ?? (b.participantCount > 1 ? `${b.participantCount} people` : "Solo")}
          </span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {live ? (
            <Badge tone="solid">
              <Equalizer bars={3} className="h-2.5" /> In session
            </Badge>
          ) : (
            <StatusBadge status={b.status} />
          )}
          {b.attended ? (
            <Badge tone="sage">
              <Check className="size-3" /> Attended
            </Badge>
          ) : null}
          {(b.status === "confirmed" || b.status === "pending") && b.startsAt > now ? (
            <span className="text-xs font-medium text-lime-text">{relativeTime(b.startsAt, now)}</span>
          ) : null}
          {b.cancelReason ? <span className="truncate text-xs text-ink-3">“{b.cancelReason}”</span> : null}
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
