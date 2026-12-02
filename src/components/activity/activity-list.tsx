import { Guitar, Mic2, PartyPopper, Sparkles, User } from "lucide-react";
import { formatDay, formatDuration, formatTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export const ACTIVITY_LABEL: Record<string, string> = {
  individual_session: "Solo session",
  band_rehearsal: "Band rehearsal",
  event_participation: "Event",
  performance: "Performance",
  contribution: "Contribution",
};

const ICON = {
  individual_session: User,
  band_rehearsal: Guitar,
  event_participation: PartyPopper,
  performance: Mic2,
  contribution: Sparkles,
} as const;

type Item = { id: string; type: string; description: string; minutes: number; occurredAt: Date; bandName?: string | null };

export function ActivityList({ items, className }: { items: Item[]; className?: string }) {
  return (
    <ol className={cn("relative space-y-1 before:absolute before:bottom-3 before:left-[19px] before:top-3 before:w-px before:bg-line", className)}>
      {items.map((a) => {
        const Icon = ICON[a.type as keyof typeof ICON] ?? Sparkles;
        return (
          <li key={a.id} className="relative flex items-start gap-3 rounded-2xl p-1.5 transition-colors hover:bg-surface-2">
            <span className="relative z-10 flex size-[26px] shrink-0 translate-x-[6px] items-center justify-center rounded-full bg-lime text-lime-ink">
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 pl-1.5">
              <p className="truncate text-sm font-medium">{a.description}</p>
              <p className="text-xs text-ink-3">
                {ACTIVITY_LABEL[a.type] ?? a.type}
                {a.bandName ? ` · ${a.bandName}` : ""} · {formatDay(a.occurredAt)}, {formatTime(a.occurredAt)}
                {a.minutes ? ` · ${formatDuration(a.minutes)}` : ""}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
