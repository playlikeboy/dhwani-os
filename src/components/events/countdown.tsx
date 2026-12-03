"use client";
import * as React from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Time until the event, one line. Shows "Live now" during the event. */
export function Countdown({ startsAt, endsAt, className }: { startsAt: string; endsAt: string; className?: string }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (now !== null && now >= start && now < end) {
    return (
      <span className={className}>
        <span className="inline-flex items-center gap-2 rounded-full bg-coral px-3 py-1 text-xs font-semibold text-coral-ink">
          <span className="size-2 animate-pulse rounded-full bg-current" /> Live now
        </span>
      </span>
    );
  }
  if (now !== null && now >= end) return <span className={className}>Ended</span>;
  const p = parts(now === null ? 0 : start - now);
  // One line, minute resolution: a rehearsal reminder, not a launch clock.
  const text =
    now === null
      ? "\u00a0"
      : p.d > 1
        ? `Starts in ${p.d} days`
        : p.d === 1
          ? `Starts in 1 day ${p.h}h`
          : p.h > 0
            ? `Starts in ${p.h}h ${p.m}m`
            : `Starts in ${Math.max(1, p.m)} min`;
  return (
    <p className={className} role="timer" aria-live="off">
      <span className="text-sm font-medium tabular-nums text-white/85">{text}</span>
    </p>
  );
}
