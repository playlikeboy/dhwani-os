import { Clock, FileText, MapPin, ShieldAlert, Users } from "lucide-react";
import { Equalizer, Vinyl } from "@/components/music/art";
import { DateBlock } from "@/components/events/date-block";
import { Countdown } from "@/components/events/countdown";
import { formatDayLong, formatDuration, formatTime } from "@/lib/time";
import type { MeetingDetail } from "@/server/services/meetings";
import { MEETING_AUDIENCE_LABELS, MEETING_TYPE_ACCENT, MEETING_TYPE_LABELS } from "./labels";

/** Poster-style header for a meeting. Always-dark (stage) regardless of theme. */
export function MeetingHero({ m }: { m: MeetingDetail }) {
  const accent = MEETING_TYPE_ACCENT[m.type];
  const minutes = Math.round((m.endsAt.getTime() - m.startsAt.getTime()) / 60000);
  const live = m.status === "scheduled" && !m.isOver;
  return (
    <header
      className="grain relative isolate overflow-hidden rounded-[1.75rem] p-5 text-white sm:p-8"
      style={{
        background: `radial-gradient(130% 100% at 0% 0%, color-mix(in oklab, ${accent} 70%, #0b0b0a) 0%, color-mix(in oklab, ${accent} 22%, #0b0b0a) 48%, #0b0b0a 100%)`,
      }}
    >
      <Vinyl className="pointer-events-none absolute -right-28 -top-28 -z-10 w-64 opacity-30 sm:-bottom-24 sm:-right-24 sm:top-auto sm:w-72 sm:opacity-40" label={accent} spinning={live} />
      <div className="flex items-start gap-4 sm:gap-6">
        <DateBlock date={m.startsAt} accent="rgba(255,255,255,0.92)" size="lg" className="hidden sm:flex" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-white/70">
            <span className="inline-flex items-center gap-1.5">
              {live ? <Equalizer bars={3} className="h-3 w-3 text-white" /> : null}
              {MEETING_TYPE_LABELS[m.type]}
            </span>
            {m.mandatory ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-coral px-2 py-0.5 font-bold text-coral-ink">
                <ShieldAlert className="size-3" /> Attendance required
              </span>
            ) : null}
          </p>
          <h1 className="mt-2 text-balance font-display text-3xl font-bold leading-[1.05] tracking-tight sm:text-5xl">{m.title}</h1>
          <ul className="mt-4 space-y-1.5 text-[15px] text-white/85">
            <li className="flex items-start gap-2">
              <Clock className="mt-1 size-4 shrink-0 text-white/60" />
              <span>
                {formatDayLong(m.startsAt)} · {formatTime(m.startsAt)} – {formatTime(m.endsAt)}{" "}
                <span className="whitespace-nowrap text-white/50">({formatDuration(minutes)})</span>
              </span>
            </li>
            <li className="flex items-center gap-2">
              <MapPin className="size-4 shrink-0 text-white/60" />
              {m.location}
            </li>
            <li className="flex items-center gap-2">
              <Users className="size-4 shrink-0 text-white/60" />
              {m.audience === "band" && m.bandName ? m.bandName : MEETING_AUDIENCE_LABELS[m.audience]} · {m.counts.invited} invited
            </li>
            {m.attachmentUrl ? (
              <li className="flex items-center gap-2">
                <FileText className="size-4 shrink-0 text-white/60" />
                <a href={m.attachmentUrl} target="_blank" rel="noopener noreferrer" className="underline decoration-white/40 underline-offset-4 hover:decoration-white">
                  Meeting document
                </a>
              </li>
            ) : null}
          </ul>
          {live ? (
            <Countdown startsAt={m.startsAt.toISOString()} endsAt={m.endsAt.toISOString()} className="mt-5 block" />
          ) : null}
        </div>
      </div>
    </header>
  );
}

/** Renders agenda text: "- " / "* " / "1. " lines become a numbered track list. */
export function Agenda({ text }: { text: string }) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const items = lines.map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, ""));
  const isList = lines.length > 1 || /^([-*•]|\d+[.)])\s+/.test(lines[0] ?? "");
  if (!isList) return <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">{text}</p>;
  return (
    <ol className="space-y-1">
      {items.map((item, i) => (
        <li key={i} className="flex items-baseline gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
          <span className="w-6 shrink-0 text-right font-mono text-xs text-ink-3">{String(i + 1).padStart(2, "0")}</span>
          <span className="text-[15px] leading-snug">{item}</span>
        </li>
      ))}
    </ol>
  );
}

export function RsvpStats({ counts }: { counts: MeetingDetail["counts"] }) {
  const noReply = Math.max(0, counts.invited - counts.going - counts.maybe - counts.notGoing);
  const total = Math.max(1, counts.invited);
  const seg = [
    { label: "Going", n: counts.going, cls: "bg-lime" },
    { label: "Maybe", n: counts.maybe, cls: "bg-amber" },
    { label: "Not going", n: counts.notGoing, cls: "bg-ink-3" },
    { label: "No reply", n: noReply, cls: "bg-surface-3" },
  ];
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={seg.map((s) => `${s.n} ${s.label}`).join(", ")}>
        {seg.map((s) =>
          s.n > 0 ? <span key={s.label} className={`${s.cls} h-full transition-all duration-700`} style={{ width: `${(s.n / total) * 100}%` }} /> : null,
        )}
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
        {seg.map((s) => (
          <div key={s.label}>
            <dt className="flex items-center justify-center gap-1.5 text-[11px] text-ink-3">
              <span className={`size-2 rounded-full ${s.cls}`} />
              {s.label}
            </dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{s.n}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
