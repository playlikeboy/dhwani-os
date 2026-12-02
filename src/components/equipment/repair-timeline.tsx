import { Check, Circle } from "lucide-react";
import { Avatar } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { PhotoGallery } from "./lightbox";
import { REPAIR_META, REPAIR_PATH, type RepairStatus } from "./status";

export type TimelineEvent = {
  id: string;
  toStatus: RepairStatus;
  fromStatus: RepairStatus | null;
  note: string;
  byName: string;
  byImage: string | null;
  at: string;
  photos: string[];
};

/** Parcel-tracking style repair progress: what happened (with who/when), then what's left. */
export function RepairTimeline({ events, status }: { events: TimelineEvent[]; status: RepairStatus }) {
  const reached = new Set(events.map((e) => e.toStatus));
  const idx = REPAIR_PATH.indexOf(status === "waiting_parts" ? "in_progress" : status);
  const upcoming = status === "closed" ? [] : REPAIR_PATH.slice(idx + 1).filter((s) => !reached.has(s));
  const last = events.at(-1);
  return (
    <ol className="relative">
      {events.map((e, i) => {
        const isLast = e === last;
        const failed = e.fromStatus === "repaired" && e.toStatus === "in_progress";
        const meta = REPAIR_META[e.toStatus];
        return (
          <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < events.length - 1 || upcoming.length > 0 ? (
              <span aria-hidden className={cn("absolute left-[13px] top-7 bottom-0 w-0.5", isLast ? "bg-gradient-to-b from-lime/70 to-line" : "bg-lime/60")} />
            ) : null}
            <span
              className={cn(
                "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-surface",
                failed ? "bg-danger text-white" : isLast && status !== "closed" && status !== "verified" ? "bg-amber text-black" : "bg-lime text-lime-ink",
              )}
            >
              {isLast && status !== "closed" && status !== "verified" ? (
                <span className="absolute inset-0 rounded-full bg-amber/60 motion-safe:animate-ping" aria-hidden />
              ) : null}
              <Check className="relative size-4" strokeWidth={3} />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                {failed ? "Verification failed" : meta.label}
                <time className="font-mono text-[11px] font-normal text-ink-3" dateTime={e.at}>
                  {formatDateTime(new Date(e.at))}
                </time>
              </p>
              <p className="mt-0.5 whitespace-pre-line text-sm text-ink-2">{e.note}</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-3">
                <Avatar name={e.byName} src={e.byImage} size="xs" className="size-5 text-[9px]" /> {e.toStatus === "reported" ? "Reported by" : "Updated by"} {e.byName}
              </p>
              {e.photos.length ? <PhotoGallery photos={e.photos} size="sm" className="mt-2" /> : null}
            </div>
          </li>
        );
      })}
      {upcoming.map((s, i) => (
        <li key={s} className="relative flex gap-3 pb-4 last:pb-0">
          {i < upcoming.length - 1 ? <span aria-hidden className="absolute left-[13px] top-7 bottom-0 w-0.5 border-l-2 border-dashed border-line" /> : null}
          <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3 ring-4 ring-surface">
            <Circle className="size-2.5 fill-current" />
          </span>
          <p className="pt-1 text-sm text-ink-3">{REPAIR_META[s].label}</p>
        </li>
      ))}
    </ol>
  );
}
