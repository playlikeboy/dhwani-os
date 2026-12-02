"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Lock, Users } from "lucide-react";
import { fitsAvailability, mergeWindows, overlaps, overridesForDate, windowsForDate, type DateOverride } from "@/lib/availability";
import { formatDuration, formatHm, formatTime, fromLocal, localDateOf, toLocalParts, weekdayOf, type LocalDate } from "@/lib/time";
import { haptic, play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import {
  HATCH,
  HATCH_CORAL,
  bandHue,
  clipToDay,
  isLive,
  occupies,
  type BookingRules,
  type CalBooking,
  type ScheduleData,
  type Selection,
  type Windows,
} from "./types";

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type GridProps = {
  dates: LocalDate[];
  data: ScheduleData;
  windows: Windows;
  overrides?: DateOverride[];
  rules: BookingRules;
  now: Date;
  latestDate: LocalDate;
  canBook: boolean;
  onSelect: (sel: Selection) => void;
  hourPx?: number;
  /** Local minute to scroll to initially. */
  scrollToMinute?: number;
  className?: string;
};

type DragState = { date: LocalDate; anchor: number; cur: number; pointerId: number; moved: boolean; y0: number; x0: number; touch: boolean };

/** Why a candidate range can't be booked (null = bookable). Mirrors the server rules for instant feedback. */
export function selectionProblem(
  sel: Selection,
  opts: { windows: Windows; overrides?: DateOverride[]; rules: BookingRules; now: Date; latestDate: LocalDate; data: ScheduleData },
): string | null {
  const { windows, overrides = [], rules, now, latestDate, data } = opts;
  const minutes = (sel.end.getTime() - sel.start.getTime()) / 60_000;
  if (sel.start.getTime() < now.getTime() + rules.minNoticeMinutes * 60_000) return "Too soon — that time has passed or is inside the notice period";
  if (localDateOf(sel.start) > latestDate) return `You can book up to ${rules.maxAdvanceDays} days ahead`;
  if (minutes > rules.maxDurationMinutes) return `Max ${formatDuration(rules.maxDurationMinutes)} per session`;
  if (!fitsAvailability(sel.start, sel.end, windows, overrides)) return "The room is closed for part of that time";
  const pad = rules.bufferMinutes * 60_000;
  const clash = data.bookings.some(
    (b) => isLive(b) && overlaps({ start: new Date(b.startsAt.getTime() - pad), end: new Date(b.endsAt.getTime() + pad) }, sel),
  );
  if (clash) return "Overlaps an existing booking";
  if (data.blocks.some((b) => overlaps({ start: b.startsAt, end: b.endsAt }, sel))) return "The room is blocked then";
  return null;
}

function BookingChip({ b, top, height, compact }: { b: CalBooking; top: number; height: number; compact: boolean }) {
  const pending = b.status === "pending";
  const past = b.status === "completed" || b.status === "no_show";
  const band = b.type === "band" && b.bandName;
  const hue = band ? bandHue(b.bandName!) : 0;
  const style: React.CSSProperties = { top, height: Math.max(height, 18) };
  if (band && !b.isMine && !pending) {
    style.background = `oklch(0.42 0.12 ${hue} / 0.9)`;
    style.borderColor = `oklch(0.7 0.15 ${hue})`;
    style.color = "#fff";
  }
  return (
    <Link
      href={`/bookings/${b.id}`}
      data-chip
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        "group absolute inset-x-1 z-10 overflow-hidden rounded-lg border px-2 py-1 text-left text-[11px] leading-tight shadow-sm transition-[transform,box-shadow] duration-150 hover:z-20 hover:-translate-y-px hover:shadow-lg active:scale-[0.98]",
        b.isMine && !pending && "border-transparent bg-lime text-lime-ink",
        !b.isMine && !band && !pending && "border-line-strong bg-surface-3 text-ink",
        pending && "border-dashed border-amber bg-amber/15 text-ink",
        past && "opacity-60",
      )}
      style={style}
      title={`${b.title} · ${formatTime(b.startsAt)}–${formatTime(b.endsAt)} · ${b.bandName ?? b.bookedBy}`}
    >
      <span className="flex items-center gap-1 font-semibold">
        {b.isParticipant && !b.isMine ? <Users className="size-3 shrink-0" /> : null}
        <span className="truncate">{b.title}</span>
      </span>
      {height > 30 ? (
        <span className="mt-0.5 block truncate opacity-75">
          {formatTime(b.startsAt)}–{formatTime(b.endsAt)}
        </span>
      ) : null}
      {height > 46 && !compact ? (
        <span className="mt-0.5 block truncate opacity-75">{b.bandName ?? b.bookedBy}</span>
      ) : null}
      {pending ? <span className="absolute right-1 top-1 size-1.5 animate-pulse rounded-full bg-amber" /> : null}
    </Link>
  );
}

export function TimeGrid({
  dates,
  data,
  windows,
  overrides = [],
  rules,
  now,
  latestDate,
  canBook,
  onSelect,
  hourPx = 52,
  scrollToMinute,
  className,
}: GridProps) {
  const pxPerMin = hourPx / 60;
  const inc = rules.slotIncrementMinutes;
  const scroller = React.useRef<HTMLDivElement>(null);
  const [drag, setDrag] = React.useState<DragState | null>(null);
  const [flash, setFlash] = React.useState<{ date: LocalDate; start: number; end: number; msg: string } | null>(null);
  const lastStep = React.useRef<number>(-1);
  const merged = React.useMemo(() => mergeWindows(windows), [windows]);
  const today = localDateOf(now);
  const nowMin = toLocalParts(now).minuteOfDay;

  // Scroll to the evening session block (or now) once per mount / view change.
  const scrollKey = dates.join(",");
  React.useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const target = scrollToMinute ?? (dates.includes(today) ? Math.max(nowMin - 90, 0) : 17 * 60);
    el.scrollTo({ top: Math.max(0, target * pxPerMin - 8), behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey]);

  const minuteFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    return Math.max(0, Math.min(1440, y / pxPerMin));
  };

  const selFor = (d: DragState) => {
    const a = d.anchor;
    const c = d.cur;
    const start = Math.min(a, c);
    const end = Math.max(a + inc, c);
    return { start, end: Math.min(end, 1440) };
  };

  const problemFor = (date: LocalDate, s: number, e: number) =>
    selectionProblem({ start: fromLocal(date, s), end: fromLocal(date, e) }, { windows, overrides, rules, now, latestDate, data });

  const onDown = (date: LocalDate) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canBook || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-chip]")) return;
    const m = minuteFromEvent(e);
    const anchor = Math.floor(m / inc) * inc;
    const touch = e.pointerType !== "mouse";
    if (!touch) e.currentTarget.setPointerCapture(e.pointerId);
    lastStep.current = anchor;
    setDrag({ date, anchor, cur: anchor + inc, pointerId: e.pointerId, moved: false, y0: e.clientY, x0: e.clientX, touch });
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (drag.touch) {
      // Touch: vertical drags scroll the page; only taps select.
      if (Math.abs(e.clientY - drag.y0) > 8 || Math.abs(e.clientX - drag.x0) > 8) setDrag(null);
      return;
    }
    const m = minuteFromEvent(e);
    const cur = m >= drag.anchor ? Math.ceil(m / inc) * inc : Math.floor(m / inc) * inc;
    if (cur !== drag.cur) {
      if (cur !== lastStep.current) {
        lastStep.current = cur;
        play("cell");
      }
      setDrag({ ...drag, cur, moved: drag.moved || Math.abs(e.clientY - drag.y0) > 6 });
    }
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const d = drag;
    setDrag(null);
    let start: number;
    let end: number;
    if (!d.moved) {
      start = d.anchor;
      end = Math.min(d.anchor + rules.defaultDurationMinutes, 1440);
      // Shorten a tap selection to fit the free stretch, if the default doesn't fit.
      while (end - start > rules.minDurationMinutes && problemFor(d.date, start, end)) end -= inc;
    } else {
      ({ start, end } = selFor(d));
    }
    const problem = problemFor(d.date, start, end);
    if (problem) {
      play("error");
      haptic([20, 40, 20]);
      setFlash({ date: d.date, start, end, msg: problem });
      window.setTimeout(() => setFlash(null), 1400);
      return;
    }
    play("open");
    haptic(12);
    onSelect({ start: fromLocal(d.date, start), end: fromLocal(d.date, end) });
  };

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const cols = dates.length;
  const eventsFor = (date: LocalDate) =>
    data.events.filter((ev) => clipToDay(ev.startsAt, ev.endsAt, date) !== null);
  const anyEvents = dates.some((d) => eventsFor(d).length > 0);

  return (
    <div className={cn("relative flex min-h-0 flex-col overflow-hidden rounded-[1.25rem] border border-line bg-surface", className)}>
      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-none">
        {/* Sticky header */}
        <div
          className="sticky top-0 z-30 grid border-b border-line bg-surface/95 backdrop-blur"
          style={{ gridTemplateColumns: `3.25rem repeat(${cols}, minmax(0, 1fr))` }}
        >
          <div className="label-mono flex items-end justify-center pb-2 !text-[9px]">IST</div>
          {dates.map((d) => {
            const isToday = d === today;
            const wd = weekdayOf(d);
            const dayOv = overridesForDate(d, overrides);
            return (
              <div key={d} className={cn("flex flex-col items-center gap-0.5 py-2", cols > 1 && "border-l border-line")}>
                <span className={cn("text-[11px] font-medium uppercase tracking-wider", isToday ? "text-lime-text" : "text-ink-3")}>
                  {DAY_SHORT[wd]}
                </span>
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full font-display text-lg font-semibold tabular-nums",
                    isToday && "bg-lime text-lime-ink",
                  )}
                >
                  {Number(d.slice(8))}
                </span>
                {dayOv.length > 0 ? (
                  <span
                    className="max-w-[92%] truncate rounded-full bg-lime/15 px-1.5 py-0.5 text-[9px] font-semibold text-lime-text"
                    title={dayOv.map((o) => o.title || "Special open day").join(" · ")}
                  >
                    {dayOv[0]!.title || "Open day"}
                  </span>
                ) : null}
              </div>
            );
          })}
          {anyEvents ? (
            <>
              <div className="label-mono flex items-center justify-center border-t border-line !text-[8px]">club</div>
              {dates.map((d) => (
                <div key={d} className={cn("flex min-h-7 flex-col gap-0.5 border-t border-line p-0.5", cols > 1 && "border-l")}>
                  {eventsFor(d).map((ev) => (
                    <Link
                      key={ev.id}
                      href={ev.href ?? `/events/${ev.slug}`}
                      className="truncate rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      style={{ background: ev.accentColor }}
                      title={`${ev.title} · ${formatTime(ev.startsAt)} · ${ev.venue}`}
                    >
                      {ev.kind === "meeting" ? "◆" : "★"} {ev.title}
                    </Link>
                  ))}
                </div>
              ))}
            </>
          ) : null}
        </div>

        {/* Body */}
        <div className="grid" style={{ gridTemplateColumns: `3.25rem repeat(${cols}, minmax(0, 1fr))` }}>
          <div className="relative" style={{ height: 24 * hourPx }}>
            {hours.map((h) =>
              h === 0 ? null : (
                <span
                  key={h}
                  className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-ink-3"
                  style={{ top: h * hourPx }}
                >
                  {h === 12 ? "12 PM" : h < 12 ? `${h} AM` : `${h - 12} PM`}
                </span>
              ),
            )}
          </div>
          {dates.map((date) => {
            const open = windowsForDate(date, windows, overrides, merged);
            const closed: Array<[number, number]> = [];
            let c = 0;
            for (const [s, e] of open) {
              if (s > c) closed.push([c, s]);
              c = Math.max(c, e);
            }
            if (c < 1440) closed.push([c, 1440]);
            const dayStartMs = fromLocal(date, 0).getTime();
            const earliestMin = (now.getTime() + rules.minNoticeMinutes * 60_000 - dayStartMs) / 60_000;
            const sel = drag && drag.date === date && !drag.touch ? selFor(drag) : null;
            const selProblem = sel ? problemFor(date, sel.start, sel.end) : null;
            const outOfRange = date > latestDate;
            return (
              <div
                key={date}
                className={cn("relative select-none", cols > 1 && "border-l border-line", canBook && !outOfRange && "cursor-crosshair")}
                style={{
                  height: 24 * hourPx,
                  touchAction: "pan-y",
                  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${hourPx - 1}px, var(--line) ${hourPx - 1}px ${hourPx}px), repeating-linear-gradient(to bottom, transparent 0 ${hourPx / 2 - 1}px, color-mix(in oklab, var(--line) 45%, transparent) ${hourPx / 2 - 1}px ${hourPx / 2}px)`,
                }}
                onPointerDown={onDown(date)}
                onPointerMove={onMove}
                onPointerUp={finish}
                onPointerCancel={() => setDrag(null)}
              >
                {/* open windows glow */}
                {open.map(([s, e]) => (
                  <div
                    key={`o${s}`}
                    className="pointer-events-none absolute inset-x-0 bg-lime/[0.045]"
                    style={{ top: s * pxPerMin, height: (e - s) * pxPerMin }}
                  />
                ))}
                {/* closed hours */}
                {closed.map(([s, e]) => (
                  <div
                    key={`c${s}`}
                    className="pointer-events-none absolute inset-x-0"
                    style={{ top: s * pxPerMin, height: (e - s) * pxPerMin, backgroundImage: HATCH }}
                  />
                ))}
                {/* past / notice period */}
                {earliestMin > 0 ? (
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 bg-bg/45"
                    style={{ height: Math.min(1440, earliestMin) * pxPerMin }}
                  />
                ) : null}
                {outOfRange ? <div className="pointer-events-none absolute inset-0 bg-bg/45" /> : null}
                {/* blocks */}
                {data.blocks.map((b) => {
                  const clip = clipToDay(b.startsAt, b.endsAt, date);
                  if (!clip) return null;
                  return (
                    <div
                      key={b.id}
                      data-chip
                      className="absolute inset-x-0.5 z-10 flex items-start gap-1 overflow-hidden rounded-md border border-coral/50 px-1.5 py-1 text-[10px] font-semibold text-coral"
                      style={{
                        top: clip.startMin * pxPerMin,
                        height: (clip.endMin - clip.startMin) * pxPerMin,
                        backgroundImage: HATCH_CORAL,
                      }}
                      title={`Blocked: ${b.reason}`}
                    >
                      <Lock className="mt-px size-3 shrink-0" />
                      <span className="truncate">{b.reason}</span>
                    </div>
                  );
                })}
                {/* bookings */}
                {data.bookings.filter(occupies).map((b) => {
                  const clip = clipToDay(b.startsAt, b.endsAt, date);
                  if (!clip) return null;
                  return (
                    <BookingChip
                      key={b.id}
                      b={b}
                      top={clip.startMin * pxPerMin}
                      height={(clip.endMin - clip.startMin) * pxPerMin - 2}
                      compact={cols > 3}
                    />
                  );
                })}
                {/* now line */}
                {date === today ? (
                  <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: nowMin * pxPerMin }}>
                    <div className="relative h-0.5 bg-coral shadow-[0_0_10px_var(--coral)]">
                      <span className="absolute -left-1.5 -top-[5px] size-3 rounded-full bg-coral ring-2 ring-surface" />
                    </div>
                  </div>
                ) : null}
                {/* live drag selection */}
                <AnimatePresence>
                  {sel ? (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      className={cn(
                        "pointer-events-none absolute inset-x-1 z-20 rounded-lg border-2 px-2 py-1",
                        selProblem ? "border-danger bg-danger/15" : "border-lime-text bg-lime/30 shadow-[0_10px_30px_-10px_var(--lime)]",
                      )}
                      style={{ top: sel.start * pxPerMin, height: (sel.end - sel.start) * pxPerMin }}
                    >
                      <span
                        className={cn(
                          "absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold shadow-lg",
                          selProblem ? "bg-danger text-white" : "bg-ink text-bg",
                        )}
                      >
                        {formatHm(sel.start)}–{formatHm(sel.end)} · {formatDuration(sel.end - sel.start)}
                      </span>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
                {/* refusal flash */}
                <AnimatePresence>
                  {flash && flash.date === date ? (
                    <motion.div
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: [0, -5, 5, -3, 3, 0] }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.35 }}
                      className="pointer-events-none absolute inset-x-1 z-30 rounded-lg border-2 border-danger bg-danger/20"
                      style={{ top: flash.start * pxPerMin, height: Math.max(18, (flash.end - flash.start) * pxPerMin) }}
                    >
                      <span className="absolute left-1 right-1 top-1 rounded-md bg-danger px-1.5 py-1 text-[10px] font-semibold leading-tight text-white">
                        {flash.msg}
                      </span>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
