"use client";
import * as React from "react";
import { animate, useInView, useReducedMotion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

function CountUp({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (v: number) =>
      `${v.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
    if (!inView || reduce) {
      el.textContent = fmt(value);
      return;
    }
    const c = animate(0, value, { duration: 1.1, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => (el.textContent = fmt(v)) });
    return () => c.stop();
  }, [inView, reduce, value, decimals, suffix]);
  return <span ref={ref}>{value.toLocaleString("en-IN")}</span>;
}

export type Kpi = {
  label: string;
  value: number;
  /** Render as a percentage (value is 0–1). */
  percent?: boolean;
  decimals?: number;
  suffix?: string;
  previous?: number | null;
  /** Whether an increase is good (default true). */
  upIsGood?: boolean;
  hint?: string;
  accent?: boolean;
};

export function KpiTile({ kpi }: { kpi: Kpi }) {
  const shown = kpi.percent ? Math.round(kpi.value * 1000) / 10 : kpi.value;
  const suffix = kpi.percent ? "%" : (kpi.suffix ?? "");
  const decimals = kpi.percent ? (Number.isInteger(shown) ? 0 : 1) : (kpi.decimals ?? 0);
  let delta: React.ReactNode = null;
  if (kpi.previous !== undefined && kpi.previous !== null) {
    const diff = kpi.value - kpi.previous;
    const flat = Math.abs(diff) < (kpi.percent ? 0.005 : 0.05);
    const good = flat ? null : (diff > 0) === (kpi.upIsGood ?? true);
    const Icon = flat ? Minus : diff > 0 ? ArrowUpRight : ArrowDownRight;
    const text = kpi.percent
      ? `${diff > 0 ? "+" : ""}${Math.round(diff * 1000) / 10} pts`
      : kpi.previous === 0
        ? diff > 0
          ? "new"
          : "—"
        : `${diff > 0 ? "+" : ""}${Math.round((diff / kpi.previous) * 100)}%`;
    delta = (
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium",
          good === null ? "bg-surface-2 text-ink-3" : good ? "bg-lime/20 text-lime-text" : "bg-coral/15 text-coral",
          kpi.accent && "bg-lime-ink/10 text-lime-ink",
        )}
        title="vs the same length of time just before"
      >
        <Icon className="size-3" aria-hidden />
        {flat ? "flat" : text}
      </span>
    );
  }
  return (
    <div
      className={cn(
        "card relative overflow-hidden p-4 transition-transform duration-300 hover:-translate-y-0.5",
        kpi.accent && "border-transparent bg-lime text-lime-ink",
      )}
    >
      <p className={cn("label-mono", kpi.accent && "!text-lime-ink/70")}>{kpi.label}</p>
      <p className="mt-3 font-display text-3xl font-semibold leading-none tracking-tight md:text-4xl">
        <CountUp value={shown} decimals={decimals} suffix={suffix} />
      </p>
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-2">
        {delta}
        {kpi.hint ? <span className={cn("text-xs text-ink-3", kpi.accent && "text-lime-ink/70")}>{kpi.hint}</span> : null}
      </div>
    </div>
  );
}

export function KpiGrid({ kpis, className }: { kpis: Kpi[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4", className)}>
      {kpis.map((k) => (
        <KpiTile key={k.label} kpi={k} />
      ))}
    </div>
  );
}
