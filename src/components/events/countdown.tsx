"use client";
import * as React from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Live countdown — flips digits every second. Shows "Live now" during the event. */
export function Countdown({ startsAt, endsAt, className }: { startsAt: string; endsAt: string; className?: string }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  if (now !== null && now >= start && now < end) {
    return (
      <span className={className}>
        <span className="inline-flex items-center gap-2 rounded-full bg-coral px-3 py-1 font-mono text-xs font-bold uppercase tracking-widest text-coral-ink">
          <span className="size-2 animate-pulse rounded-full bg-current" /> Live now
        </span>
      </span>
    );
  }
  const p = parts(now === null ? start - start : start - now);
  const cells: Array<[number, string]> = [
    [p.d, "days"],
    [p.h, "hrs"],
    [p.m, "min"],
    [p.s, "sec"],
  ];
  return (
    <div className={className} aria-label="Time until the event" role="timer" aria-live="off">
      <div className="flex gap-2">
        {cells.map(([v, l]) => (
          <div key={l} className="flex min-w-14 flex-col items-center rounded-xl bg-black/30 px-2 py-2 backdrop-blur">
            <span
              key={now === null ? "x" : v}
              className="font-display text-2xl font-bold tabular-nums leading-none text-white animate-[rise_.35s_cubic-bezier(.16,1,.3,1)]"
            >
              {now === null ? "--" : String(v).padStart(2, "0")}
            </span>
            <span className="mt-1 font-mono text-[9px] uppercase tracking-widest text-white/60">{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
