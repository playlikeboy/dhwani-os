/**
 * Hand-built animated musical SVGs. Pure CSS animation (no JS), so they're cheap and
 * automatically calmed by prefers-reduced-motion in globals.css.
 */
import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

type ArtProps = { className?: string; animate?: boolean };

export function DhwaniLogo({ size = 36, className, spin }: { size?: number; className?: string; spin?: boolean }) {
  return (
    <span className={cn("relative inline-flex shrink-0 rounded-full", className)} style={{ width: size, height: size }}>
      <Image
        src="/logo.png"
        alt="Dhwani"
        width={size}
        height={size}
        priority
        className={cn("rounded-full", spin && "animate-spin-slow")}
      />
    </span>
  );
}

/** Live equalizer — the app's "now playing" signature. */
export function Equalizer({ bars = 5, className, playing = true }: { bars?: number; className?: string; playing?: boolean }) {
  return (
    <span className={cn("inline-flex h-4 items-end gap-[2px]", className)} aria-hidden>
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={cn("w-[3px] origin-bottom rounded-full bg-current", playing && "animate-eq")}
          style={{
            height: "100%",
            animationDelay: `${(i * 0.17) % 0.9}s`,
            animationDuration: `${0.8 + ((i * 37) % 5) / 10}s`,
            transform: playing ? undefined : `scaleY(${0.3 + ((i * 29) % 7) / 10})`,
          }}
        />
      ))}
    </span>
  );
}

/** Big animated waveform used on the login + landing hero. */
export function Waveform({ className, bars = 64 }: { className?: string; bars?: number }) {
  return (
    <div className={cn("flex h-full w-full items-center gap-[3px]", className)} aria-hidden>
      {Array.from({ length: bars }, (_, i) => {
        const env = Math.sin((i / bars) * Math.PI);
        const h = 18 + env * 70 + ((i * 53) % 13);
        return (
          <span
            key={i}
            className="flex-1 animate-eq rounded-full bg-current"
            style={{
              height: `${h}%`,
              animationDelay: `${((i * 0.071) % 1.1).toFixed(2)}s`,
              animationDuration: `${(0.9 + ((i * 17) % 9) / 10).toFixed(2)}s`,
              opacity: 0.35 + env * 0.65,
            }}
          />
        );
      })}
    </div>
  );
}

export function Vinyl({ className, label = "#c6f432", spinning = true }: ArtProps & { label?: string; spinning?: boolean }) {
  return (
    <svg viewBox="0 0 200 200" className={cn(spinning && "animate-spin-slow", className)} aria-hidden>
      <defs>
        <radialGradient id="vinyl-sheen" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#3a3a36" />
          <stop offset="0.45" stopColor="#121210" />
          <stop offset="1" stopColor="#050505" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="98" fill="url(#vinyl-sheen)" />
      {[88, 80, 72, 64, 56, 48].map((r) => (
        <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
      ))}
      <path d="M40 60 A75 75 0 0 1 90 28" stroke="#fff" strokeOpacity="0.18" strokeWidth="6" strokeLinecap="round" fill="none" />
      <circle cx="100" cy="100" r="32" fill={label} />
      <text x="100" y="97" textAnchor="middle" fontSize="9" fontFamily="monospace" fill="#111" letterSpacing="2">
        DHWANI
      </text>
      <text x="100" y="110" textAnchor="middle" fontSize="6" fontFamily="monospace" fill="#111" opacity="0.7">
        SIDE A · 33⅓
      </text>
      <circle cx="100" cy="100" r="3.5" fill="#0b0b0a" />
    </svg>
  );
}

/** Cassette with turning reels — nod to the club site's tape-deck identity. */
export function Cassette({ className, title = "DHWANI VOL. 1" }: ArtProps & { title?: string }) {
  const reel = (cx: number) => (
    <g style={{ transformOrigin: `${cx}px 62px` }} className="animate-spin-slow">
      <circle cx={cx} cy="62" r="13" fill="#0b0b0a" stroke="#c6f432" strokeWidth="2" />
      {[0, 60, 120].map((a) => (
        <rect key={a} x={cx - 1.5} y="51" width="3" height="22" rx="1.5" fill="#c6f432" transform={`rotate(${a} ${cx} 62)`} />
      ))}
      <circle cx={cx} cy="62" r="4" fill="#0b0b0a" />
    </g>
  );
  return (
    <svg viewBox="0 0 200 128" className={className} aria-hidden>
      <rect x="2" y="2" width="196" height="124" rx="12" fill="#1b1b18" stroke="#3a3a34" strokeWidth="2" />
      <rect x="16" y="14" width="168" height="34" rx="5" fill="#f3efe2" />
      <rect x="16" y="14" width="168" height="8" rx="3" fill="#ff6b4a" />
      <text x="24" y="40" fontSize="11" fontFamily="monospace" fontWeight="700" fill="#15150f" letterSpacing="1.5">
        {title}
      </text>
      <rect x="46" y="44" width="108" height="36" rx="18" fill="#0f0f0d" />
      {reel(66)}
      {reel(134)}
      <path d="M40 126 L54 98 H146 L160 126" fill="#252521" />
      {[70, 90, 110, 130].map((x) => (
        <circle key={x} cx={x} cy="114" r="3" fill="#0b0b0a" />
      ))}
    </svg>
  );
}

/** Floating notes for empty states + celebrations. */
export function FloatingNotes({ className }: ArtProps) {
  const notes = [
    { x: 10, y: 60, d: 0, s: 1 },
    { x: 60, y: 20, d: 0.8, s: 0.8 },
    { x: 110, y: 50, d: 1.6, s: 1.1 },
    { x: 150, y: 15, d: 2.4, s: 0.7 },
  ];
  return (
    <svg viewBox="0 0 180 100" className={className} aria-hidden>
      {notes.map((n, i) => (
        <g key={i} style={{ animationDelay: `${n.d}s`, transformBox: "fill-box", transformOrigin: "center" }} className="animate-float">
          <g transform={`translate(${n.x} ${n.y}) scale(${n.s})`}>
            {i % 2 === 0 ? (
              <path d="M8 26a6 5 0 1 1-6-5V0h2l14 4v6L8 7v19Z" fill="currentColor" />
            ) : (
              <path d="M6 24a6 5 0 1 1-6-5V2l22-4v20a6 5 0 1 1-2-4V4L6 7v17Z" fill="currentColor" />
            )}
          </g>
        </g>
      ))}
    </svg>
  );
}

/* ───────────── Animated instrument icons (24px grid, stroke style matching Lucide) ───────────── */

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export function GuitarIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <path d="M19 3l2 2-6.5 6.5" />
        <path d="M17 4.5l2.5 2.5" />
        <path d="M10.4 9.6c-1.8-1-4.2-.6-5.7.9-1.6 1.6-1.8 4-.5 5.7l-.8.8c-.9.9-.9 2.4 0 3.3s2.4.9 3.3 0l.8-.8c1.7 1.3 4.1 1.1 5.7-.5 1.5-1.5 1.9-3.9.9-5.7" />
        <circle cx="9.5" cy="14.5" r="1.4" />
      </g>
      <g className={cn(animate && "animate-strum")} {...S} strokeWidth={0.9} opacity={0.8}>
        <path d="M7 17l7.5-7.5" />
        <path d="M8 18l7.5-7.5" />
      </g>
    </svg>
  );
}

export function DrumIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <ellipse cx="12" cy="13" rx="8" ry="3" />
        <path d="M4 13v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5" />
        <path d="M7 15.6v4M12 16v5M17 15.6v4" opacity="0.6" />
      </g>
      <g style={{ transformOrigin: "6px 10px", transformBox: "view-box" }} className={cn(animate && "animate-hit")} {...S}>
        <path d="M6 10L2.5 3.5" />
      </g>
      <g
        style={{ transformOrigin: "18px 10px", transformBox: "view-box", animationDelay: "0.4s" }}
        className={cn(animate && "animate-hit")}
        {...S}
      >
        <path d="M18 10l3.5-6.5" />
      </g>
    </svg>
  );
}

export function KeysIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <rect x="2.5" y="6" width="19" height="12" rx="2" />
        <path d="M7.25 6v12M12 6v12M16.75 6v12" opacity="0.5" />
      </g>
      {[5.2, 9.9, 14.6, 19].map((x, i) => (
        <rect
          key={x}
          x={x - 1.1}
          y="6"
          width="2.2"
          height="6.5"
          rx="0.6"
          fill="currentColor"
          className={cn(animate && "animate-key")}
          style={{ animationDelay: `${i * 0.25}s` }}
        />
      ))}
    </svg>
  );
}

export function MicIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <rect x="9" y="2.5" width="6" height="11" rx="3" />
        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6" />
      </g>
      {animate ? (
        <g {...S} strokeWidth={1.25}>
          <path d="M20.5 6.5c.9 1.3.9 3.2 0 4.5" className="animate-[eq_1.2s_ease-in-out_infinite]" style={{ transformOrigin: "20px 9px" }} />
          <path d="M3.5 6.5c-.9 1.3-.9 3.2 0 4.5" className="animate-[eq_1.2s_ease-in-out_infinite]" style={{ transformOrigin: "4px 9px", animationDelay: ".3s" }} />
        </g>
      ) : null}
    </svg>
  );
}

export function HeadphonesIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn(animate && "animate-bob", className)} aria-hidden>
      <g {...S}>
        <path d="M3.5 15v-3a8.5 8.5 0 0 1 17 0v3" />
        <rect x="2.5" y="14" width="4.5" height="7" rx="1.8" />
        <rect x="17" y="14" width="4.5" height="7" rx="1.8" />
      </g>
    </svg>
  );
}

export function ViolinIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <path d="M9 20.5c-2.5 0-4-1.6-4-3.6 0-1.2.7-2 .7-2.9 0-.8-.7-1.4-.7-2.4C5 9.8 6.6 8.5 9 8.5s4 1.3 4 3.1c0 1-.7 1.6-.7 2.4 0 .9.7 1.7.7 2.9 0 2-1.5 3.6-4 3.6Z" />
        <path d="M9 8.5V3M8 3h2" />
      </g>
      <g className={cn(animate && "animate-[strum_1.4s_ease-in-out_infinite]")} {...S}>
        <path d="M14.5 6.5l6 12" />
      </g>
    </svg>
  );
}

export function NoteIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn(animate && "animate-bob", className)} aria-hidden>
      <g {...S}>
        <circle cx="7" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
        <path d="M10 18V5l11-2v13" />
      </g>
    </svg>
  );
}

export function SlidersIcon({ className, animate = true }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <g {...S}>
        <path d="M5 3v18M12 3v18M19 3v18" opacity="0.45" />
      </g>
      {[5, 12, 19].map((x, i) => (
        <rect
          key={x}
          x={x - 2.5}
          y="10"
          width="5"
          height="3.5"
          rx="1"
          fill="currentColor"
          className={cn(animate && "animate-[slide_2.4s_ease-in-out_infinite]")}
          style={{ animationDelay: `${i * 0.4}s` }}
        />
      ))}
    </svg>
  );
}

/** Pick the instrument art for a musical role. */
export function RoleIcon({ role, className, animate }: { role: string; className?: string; animate?: boolean }) {
  switch (role) {
    case "guitarist":
    case "bassist":
      return <GuitarIcon className={className} animate={animate} />;
    case "drummer":
    case "percussionist":
      return <DrumIcon className={className} animate={animate} />;
    case "keyboardist":
    case "pianist":
      return <KeysIcon className={className} animate={animate} />;
    case "vocalist":
      return <MicIcon className={className} animate={animate} />;
    case "violinist":
      return <ViolinIcon className={className} animate={animate} />;
    case "producer":
    case "sound_engineer":
      return <SlidersIcon className={className} animate={animate} />;
    case "composer":
    case "flautist":
      return <NoteIcon className={className} animate={animate} />;
    default:
      return <HeadphonesIcon className={className} animate={animate} />;
  }
}

/** Success burst: ring pulse + check drawn in + flying notes. */
export function SuccessBurst({ className }: { className?: string }) {
  return (
    <div className={cn("relative mx-auto size-28", className)} aria-hidden>
      <span className="absolute inset-0 animate-pulse-ring rounded-full bg-lime/40" />
      <span className="absolute inset-0 animate-pulse-ring rounded-full bg-lime/30 [animation-delay:.4s]" />
      <span className="absolute inset-3 flex animate-[pop_.5s_cubic-bezier(.3,1.5,.5,1)_both] items-center justify-center rounded-full bg-lime text-lime-ink">
        <svg viewBox="0 0 24 24" className="size-12">
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="24"
            strokeDashoffset="24"
            style={{ animation: "draw .45s .25s ease-out forwards" }}
          />
        </svg>
      </span>
      <FloatingNotes className="absolute -left-10 -top-8 w-48 text-lime-text opacity-80" />
    </div>
  );
}
