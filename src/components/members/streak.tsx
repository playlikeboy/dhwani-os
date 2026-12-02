import { cn } from "@/lib/utils";

/** Animated flame + streak count. Grey when the streak is cold. */
export function StreakFlame({ days, className, size = "sm" }: { days: number; className?: string; size?: "sm" | "lg" }) {
  const hot = days > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-semibold tabular-nums",
        hot ? "text-coral" : "text-ink-3",
        size === "lg" ? "text-3xl" : "text-xs",
        className,
      )}
      title={hot ? `${days}-day streak` : "No active streak"}
    >
      <svg
        viewBox="0 0 24 24"
        className={cn(size === "lg" ? "size-9" : "size-3.5", hot && "origin-bottom animate-bob")}
        aria-hidden
      >
        <path
          d="M12 2c.6 3.2-1.4 4.9-2.9 6.6C7.6 10.3 6 12.1 6 15a6 6 0 0 0 12 0c0-2.3-1-4.1-2.2-5.4.1 1.6-.5 2.9-1.6 3.4.4-3.6-.6-7.5-2.2-11Z"
          fill="currentColor"
        />
        {hot ? <path d="M12 21a3 3 0 0 1-3-3c0-1.7 1.3-2.6 2.2-3.8.3 1.4 1.4 1.9 2.3 2.3A3 3 0 0 1 12 21Z" fill="#ffd166" /> : null}
      </svg>
      {days}
      {size === "lg" ? <span className="text-base font-medium text-ink-3">{days === 1 ? "day" : "days"}</span> : null}
    </span>
  );
}
