import * as React from "react";
import { cn, hueOf, initials } from "@/lib/utils";

/** Deterministic pseudo-random sequence for a band's generated waveform. */
function bars(seed: string, count: number) {
  let h = hueOf(seed) + 7;
  return Array.from({ length: count }, (_, i) => {
    h = (h * 9301 + 49297) % 233280;
    const env = Math.sin(((i + 0.5) / count) * Math.PI);
    return 0.18 + env * 0.55 + (h / 233280) * 0.27;
  });
}

/**
 * Band cover art: the uploaded logo, or a generated "record sleeve" — accent colour,
 * a waveform unique to the band name and a slowly turning vinyl edge.
 */
export function BandCover({
  name,
  accentColor,
  logoUrl,
  className,
  animated = true,
  showName = true,
}: {
  name: string;
  accentColor: string;
  logoUrl?: string | null;
  className?: string;
  animated?: boolean;
  showName?: boolean;
}) {
  const wave = bars(name, 28);
  return (
    <div
      className={cn("grain relative isolate overflow-hidden bg-[#0f0f0d]", className)}
      style={{ ["--band" as string]: accentColor }}
      aria-hidden
    >
      <div
        className="absolute -right-10 -top-16 size-48 rounded-full opacity-60 blur-2xl"
        style={{ background: accentColor }}
      />
      <div className="absolute -bottom-20 -left-10 size-40 rounded-full opacity-25 blur-2xl" style={{ background: accentColor }} />
      {/* vinyl edge */}
      <svg
        viewBox="0 0 100 100"
        className={cn("absolute -bottom-1/3 -right-1/4 h-[150%] opacity-80", animated && "animate-spin-slow")}
      >
        <circle cx="50" cy="50" r="49" fill="#070707" />
        {[44, 39, 34, 29, 24].map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#fff" strokeOpacity="0.07" strokeWidth="0.6" />
        ))}
        <circle cx="50" cy="50" r="15" fill={accentColor} />
        <circle cx="50" cy="50" r="1.8" fill="#070707" />
      </svg>
      {/* waveform */}
      <div className="absolute inset-x-4 bottom-4 flex h-1/3 items-end gap-[3px]">
        {wave.map((h, i) => (
          <span
            key={i}
            className={cn("flex-1 origin-bottom rounded-full", animated && "animate-eq")}
            style={{
              height: `${Math.round(h * 100)}%`,
              background: accentColor,
              opacity: 0.35 + h * 0.6,
              animationDelay: `${((i * 0.083) % 1.1).toFixed(2)}s`,
              animationDuration: `${(1 + ((i * 13) % 7) / 10).toFixed(2)}s`,
            }}
          />
        ))}
      </div>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logoUrl}
          alt=""
          className="absolute left-4 top-4 size-14 rounded-2xl object-cover shadow-xl ring-1 ring-white/10"
          referrerPolicy="no-referrer"
          loading="lazy"
        />
      ) : showName ? (
        <span
          className="absolute left-4 top-4 flex size-14 items-center justify-center rounded-2xl font-display text-xl font-bold text-black shadow-xl"
          style={{ background: accentColor }}
        >
          {initials(name)}
        </span>
      ) : null}
    </div>
  );
}

/** Small square band mark for lists. */
export function BandMark({
  name,
  accentColor,
  logoUrl,
  size = 44,
  className,
}: {
  name: string;
  accentColor: string;
  logoUrl?: string | null;
  size?: number;
  className?: string;
}) {
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt=""
        width={size}
        height={size}
        className={cn("shrink-0 rounded-xl object-cover", className)}
        style={{ width: size, height: size }}
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    );
  }
  return (
    <span
      className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl font-display font-bold text-black", className)}
      style={{ width: size, height: size, background: accentColor, fontSize: size * 0.36 }}
      aria-hidden
    >
      <span className="absolute -bottom-1/2 -right-1/2 size-full rounded-full bg-black/25" />
      <span className="relative">{initials(name)}</span>
    </span>
  );
}
