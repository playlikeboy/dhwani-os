"use client";
import * as React from "react";
import { motion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { AXIS, ChartCard, ChartTooltip, SERIES, TableView, compact, pct, useAnimate } from "./chart-kit";

const BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];
const GRID = { stroke: "var(--line)", strokeDasharray: undefined, vertical: false } as const;
const CURSOR = { fill: "var(--surface-2)", opacity: 0.6 };

/* ─────────── Monthly trend: bookings vs attended (same unit, one axis) ─────────── */

export type TrendPoint = { month: string; label: string; bookings: number; completedSessions: number; practiceHours: number; activeMembers: number };

export function TrendsChart({ data }: { data: TrendPoint[] }) {
  const animate = useAnimate();
  const short = data.map((d) => ({ ...d, short: d.label.split(" ")[0]?.slice(0, 3) ?? d.label }));
  return (
    <ChartCard
      eyebrow="// monthly trend"
      title="Booked vs actually played"
      description="A booking only becomes a session when someone checks in. The gap is the story."
      legend={[
        { label: "Booked", color: SERIES.booked },
        { label: "Attended sessions", color: SERIES.attended },
      ]}
    >
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={short} barGap={2} barCategoryGap="22%" margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="short" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--line)" }} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={compact} />
            <Tooltip cursor={CURSOR} content={<ChartTooltip title={(_, p) => String(p[0]?.payload?.label ?? "")} />} />
            <Bar dataKey="bookings" name="Booked" fill={SERIES.booked} radius={BAR_RADIUS} maxBarSize={18} isAnimationActive={animate} animationDuration={700} />
            <Bar
              dataKey="completedSessions"
              name="Attended sessions"
              fill={SERIES.attended}
              radius={BAR_RADIUS}
              maxBarSize={18}
              isAnimationActive={animate}
              animationDuration={900}
              animationBegin={150}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <TableView
        caption="Monthly bookings and attended sessions"
        columns={["Month", "Booked", "Attended", "Hours", "Active members"]}
        rows={data.map((d) => [d.label, d.bookings, d.completedSessions, d.practiceHours, d.activeMembers])}
      />
    </ChartCard>
  );
}

export function HoursChart({ data }: { data: TrendPoint[] }) {
  const animate = useAnimate();
  const short = data.map((d) => ({ ...d, short: d.label.split(" ")[0]?.slice(0, 3) ?? d.label }));
  const last = short[short.length - 1];
  return (
    <ChartCard eyebrow="// practice hours" title="Room-hours played per month">
      <div className="relative h-48">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={short} margin={{ top: 16, right: 30, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="hours-wash" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--s1)" stopOpacity={0.22} />
                <stop offset="1" stopColor="var(--s1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="short" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--line)" }} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={compact} />
            <Tooltip
              cursor={{ stroke: "var(--line-strong)", strokeWidth: 1 }}
              content={<ChartTooltip format={(v) => `${v}h`} title={(_, p) => String(p[0]?.payload?.label ?? "")} />}
            />
            <Area
              type="monotone"
              dataKey="practiceHours"
              name="Practice hours"
              stroke="var(--s1)"
              strokeWidth={2}
              fill="url(#hours-wash)"
              dot={false}
              activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2, fill: "var(--s1)" }}
              isAnimationActive={animate}
              animationDuration={1100}
              label={((props: { index?: number; x?: number | string; y?: number | string; value?: number | string }) =>
                props.index === short.length - 1 ? (
                  <text key="end" x={Number(props.x) + 6} y={Number(props.y) - 8} fill="var(--ink)" fontSize={11} fontWeight={600}>
                    {props.value}h
                  </text>
                ) : (
                  <g key={props.index} />
                )) as never
              }
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {last ? <p className="mt-2 text-xs text-ink-3">Latest month: {last.practiceHours}h across {last.completedSessions} sessions.</p> : null}
    </ChartCard>
  );
}

/* ─────────── Weekday & hour patterns ─────────── */

const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];

export function WeekdayChart({ data }: { data: Array<{ weekday: number; label: string; bookings: number; attended: number }> }) {
  const animate = useAnimate();
  const ordered = MON_FIRST.map((d) => data[d]!).map((d) => ({ ...d, short: d.label.slice(0, 3) }));
  return (
    <ChartCard
      eyebrow="// busiest days"
      title="When the room fills up"
      legend={[
        { label: "Booked", color: SERIES.booked },
        { label: "Attended", color: SERIES.attended },
      ]}
    >
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={ordered} barGap={2} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="short" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--line)" }} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip cursor={CURSOR} content={<ChartTooltip title={(_, p) => String(p[0]?.payload?.label ?? "")} />} />
            <Bar dataKey="bookings" name="Booked" fill={SERIES.booked} radius={BAR_RADIUS} maxBarSize={20} isAnimationActive={animate} />
            <Bar dataKey="attended" name="Attended" fill={SERIES.attended} radius={BAR_RADIUS} maxBarSize={20} isAnimationActive={animate} animationBegin={150} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

const hourLabel = (h: number) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);

export function HourChart({ data }: { data: Array<{ hour: number; bookings: number; attended: number }> }) {
  const animate = useAnimate();
  const rows = data.map((d) => ({ ...d, short: hourLabel(d.hour) }));
  return (
    <ChartCard eyebrow="// favourite slots" title="Session start times (IST)" description="Attended sessions by starting hour.">
      <div className="h-52">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} barCategoryGap={2} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="short" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--line)" }} interval={2} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip
              cursor={CURSOR}
              content={<ChartTooltip title={(_, p) => `${String(p[0]?.payload?.hour ?? "").padStart(2, "0")}:00 IST`} />}
            />
            <Bar dataKey="attended" name="Attended" fill={SERIES.attended} radius={BAR_RADIUS} maxBarSize={16} isAnimationActive={animate} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

/* ─────────── Weekday × hour heatmap (sequential lime ramp, like the contribution graph) ─────────── */

const HEAT = ["bg-g0", "bg-g1", "bg-g2", "bg-g3", "bg-g4"] as const;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function Heatmap({ heatmap, attended }: { heatmap: number[][]; attended: number[][] }) {
  const max = Math.max(1, ...heatmap.flat());
  const [hover, setHover] = React.useState<{ d: number; h: number } | null>(null);
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const readout = hover
    ? `${DAY_NAMES[hover.d]} ${String(hover.h).padStart(2, "0")}:00 — ${heatmap[hover.d]![hover.h]} booked · ${attended[hover.d]![hover.h]} attended`
    : "Hover or tap a cell";
  return (
    <ChartCard eyebrow="// heat" title="The room’s rhythm" description="Bookings by weekday and start hour (IST). Darker = busier.">
      <div className="overflow-x-auto scrollbar-none">
        <div className="min-w-[560px]">
          <div className="grid grid-cols-[2.25rem_repeat(24,minmax(0,1fr))] gap-[3px]">
            <span />
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="text-center text-[9px] text-ink-3">
                {h % 3 === 0 ? hourLabel(h) : ""}
              </span>
            ))}
            {MON_FIRST.map((d) => (
              <React.Fragment key={d}>
                <span className="pr-1 text-[10px] leading-none text-ink-3 [align-self:center]">{DAY_NAMES[d]}</span>
                {heatmap[d]!.map((v, h) => (
                  <button
                    key={h}
                    type="button"
                    data-sound="cell"
                    aria-label={`${DAY_NAMES[d]} ${h}:00, ${v} booked, ${attended[d]![h]} attended`}
                    onPointerEnter={() => {
                      setHover({ d, h });
                      if (v > 0) play("cell");
                    }}
                    onFocus={() => setHover({ d, h })}
                    onClick={() => setHover({ d, h })}
                    className={cn(
                      "aspect-square rounded-[3px] transition-transform duration-150 hover:scale-125 focus-visible:ring-2",
                      HEAT[level(v)],
                      hover?.d === d && hover?.h === h && "ring-2 ring-lime-text",
                    )}
                    style={{ animation: `cell-in .35s ${(MON_FIRST.indexOf(d) * 24 + h) * 3}ms both cubic-bezier(.16,1,.3,1)` }}
                  />
                ))}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
        <span aria-live="polite" className="font-medium text-ink-2">
          {readout}
        </span>
        <span className="flex items-center gap-1.5">
          Less
          {HEAT.map((c) => (
            <span key={c} className={cn("size-[10px] rounded-[2px]", c)} />
          ))}
          More
        </span>
      </div>
    </ChartCard>
  );
}

/* ─────────── Utilisation gauge (meter: accent fill on a lighter track) ─────────── */

export function UtilizationGauge({ value, bookedHours, availableHours }: { value: number; bookedHours: number; availableHours: number }) {
  const animate = useAnimate();
  const r = 70;
  const c = Math.PI * r; // half circle
  const clamped = Math.max(0, Math.min(1, value));
  return (
    <ChartCard eyebrow="// utilisation" title="How full is the room?" description="Booked (attended or upcoming) hours ÷ bookable hours.">
      <div className="flex flex-col items-center">
        <svg viewBox="0 0 180 104" className="w-full max-w-[16rem]" role="img" aria-label={`Room utilisation ${pct(clamped)}`}>
          <path d="M20 94 A70 70 0 0 1 160 94" fill="none" stroke="var(--surface-3)" strokeWidth="14" strokeLinecap="round" />
          <motion.path
            d="M20 94 A70 70 0 0 1 160 94"
            fill="none"
            stroke="var(--s1)"
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: animate ? c : c * (1 - clamped) }}
            animate={{ strokeDashoffset: c * (1 - clamped) }}
            transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
          />
        </svg>
        <p className="-mt-12 font-display text-5xl font-semibold">{pct(clamped)}</p>
        <p className="mt-2 text-xs text-ink-3">
          {bookedHours.toLocaleString("en-IN")}h of {availableHours.toLocaleString("en-IN")}h open
        </p>
      </div>
    </ChartCard>
  );
}

/* ─────────── Outcomes: one whole split into parts (tall segmented bar) ─────────── */

export function OutcomeBar({
  total,
  attended,
  cancelled,
  noShows,
  cancellationRate,
  noShowRate,
}: {
  total: number;
  attended: number;
  cancelled: number;
  noShows: number;
  cancellationRate: number;
  noShowRate: number;
}) {
  const other = Math.max(0, total - attended - cancelled - noShows);
  // Order keeps lime (attended) and coral (no-show) apart: they are hard to tell apart under deuteranopia.
  const parts = [
    { key: "attended", label: "Attended", value: attended, color: SERIES.attended, ink: "#fff" },
    { key: "other", label: "Upcoming / unconfirmed", value: other, color: SERIES.booked, ink: "var(--ink)" },
    { key: "cancelled", label: "Cancelled", value: cancelled, color: SERIES.secondary, ink: "#fff" },
    { key: "noshow", label: "No-show", value: noShows, color: SERIES.negative, ink: "#fff" },
  ].filter((p) => p.value > 0);
  return (
    <ChartCard eyebrow="// outcomes" title="What happened to every booking">
      {total === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">No bookings in this period yet.</p>
      ) : (
        <>
          <div className="flex h-7 w-full gap-[2px] overflow-hidden" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
            {parts.map((p, i) => {
              const share = p.value / total;
              return (
                <motion.div
                  key={p.key}
                  title={`${p.label}: ${p.value} (${pct(share)})`}
                  className="flex items-center rounded-[4px] px-2 text-[11px] font-semibold"
                  style={{ background: p.color, color: p.ink }}
                  initial={{ flexGrow: 0.0001 }}
                  animate={{ flexGrow: share }}
                  transition={{ duration: 0.9, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
                >
                  {share >= 0.1 ? pct(share) : null}
                </motion.div>
              );
            })}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
            {parts.map((p) => (
              <li key={p.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} aria-hidden />
                {p.label}
              </li>
            ))}
          </ul>
          <dl className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-surface-2 p-3">
              <dt className="label-mono">Cancellation rate</dt>
              <dd className="mt-1 font-display text-2xl font-semibold">{pct(cancellationRate)}</dd>
            </div>
            <div className="rounded-2xl bg-surface-2 p-3">
              <dt className="label-mono">No-show rate</dt>
              <dd className="mt-1 font-display text-2xl font-semibold">{pct(noShowRate)}</dd>
            </div>
          </dl>
        </>
      )}
    </ChartCard>
  );
}
