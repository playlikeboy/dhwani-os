import { cn } from "@/lib/utils";

export function CapacityBar({ going, capacity, className }: { going: number; capacity: number | null; className?: string }) {
  if (capacity === null) {
    return <p className={cn("text-xs text-ink-3", className)}>{going} going · open entry</p>;
  }
  const pct = Math.min(100, Math.round((going / Math.max(1, capacity)) * 100));
  const full = going >= capacity;
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-ink-2">
          <b className="text-ink">{going}</b> / {capacity} going
        </span>
        <span className={cn("font-medium", full ? "text-coral" : pct > 75 ? "text-amber" : "text-lime-text")}>
          {full ? "Full" : `${capacity - going} left`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-3">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700", full ? "bg-coral" : "bg-lime")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
