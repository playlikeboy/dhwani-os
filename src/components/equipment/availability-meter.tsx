import { cn } from "@/lib/utils";

/** Segmented LED-style meter, like a mixer's level indicator. */
export function AvailabilityMeter({ available, total, className }: { available: number; total: number; className?: string }) {
  const segs = Math.min(10, Math.max(1, total));
  const lit = total === 0 ? 0 : Math.round((available / total) * segs);
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex flex-1 gap-[3px]" aria-hidden>
        {Array.from({ length: segs }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-2 flex-1 rounded-[2px] transition-colors",
              i < lit ? (available / Math.max(1, total) < 0.34 ? "bg-amber" : "bg-lime") : "bg-surface-3",
            )}
          />
        ))}
      </div>
      <span className="shrink-0 text-xs tabular-nums text-ink-2">
        <b className="text-ink">{available}</b>/{total} free
      </span>
    </div>
  );
}
