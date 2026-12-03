"use client";
import * as React from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}

/** Live ticking countdown to an instant ("in 2d 4h", "starts in 12:04"). */
export function Countdown({ to, serverNow, className }: { to: string; serverNow?: number; className?: string }) {
  const target = React.useMemo(() => new Date(to).getTime(), [to]);
  // Render the server's reading first so the number is there before hydration.
  const [now, setNow] = React.useState<number | null>(serverNow ?? null);
  React.useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (now === null) return <span className={className}>&nbsp;</span>;
  const diff = target - now;
  if (diff <= 0) return <span className={className}>Happening now</span>;
  const p = parts(diff);
  const text =
    p.d > 0
      ? `${p.d}d ${p.h}h ${p.m}m`
      : `${String(p.h).padStart(2, "0")}:${String(p.m).padStart(2, "0")}:${String(p.s).padStart(2, "0")}`;
  return (
    <span className={className} suppressHydrationWarning>
      {text}
    </span>
  );
}
