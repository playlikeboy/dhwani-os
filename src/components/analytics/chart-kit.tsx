"use client";
import * as React from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * Chart palette (validated with the dataviz validator, both modes):
 *   s1 attended / positive — lime step   (light #5f8f00 · dark #79b015)
 *   s2 secondary / cancelled — violet    (light #6a5fe0 · dark #8f84ff)
 *   s3 no-show / negative — coral        (light #d24a2a · dark #e85d3a)
 * The bright brand lime (#c6f432) is too light for marks on the dark surface; it is kept
 * for the sequential heat ramp (g0–g4) and accents. s1 and s3 fail all-pairs CVD
 * separation, so they are never placed adjacent and always carry labels / a legend.
 * "Booked" (a de-emphasis series) uses the neutral line-strong grey.
 */
export const CHART_VARS =
  "[--s1:#5f8f00] [--s2:#6a5fe0] [--s3:#d24a2a] [--muted:#b9b19a] dark:[--s1:#79b015] dark:[--s2:#8f84ff] dark:[--s3:#e85d3a] dark:[--muted:#4a4a42]";

export const SERIES = {
  attended: "var(--s1)",
  secondary: "var(--s2)",
  negative: "var(--s3)",
  booked: "var(--muted)",
} as const;

export const AXIS = { fill: "var(--ink-3)", fontSize: 11 } as const;

export function useAnimate() {
  return !useReducedMotion();
}

export function ChartCard({
  eyebrow,
  title,
  description,
  legend,
  children,
  className,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  legend?: Array<{ label: string; color: string; shape?: "dot" | "line" }>;
  children: React.ReactNode;
  className?: string;
  action?: React.ReactNode;
}) {
  return (
    <section className={cn("card relative flex min-w-0 flex-col p-5", CHART_VARS, className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? <p className="label-mono mb-1">{eyebrow}</p> : null}
          <h2 className="text-lg font-semibold leading-tight">{title}</h2>
          {description ? <p className="mt-1 text-sm text-ink-3">{description}</p> : null}
        </div>
        {action}
      </header>
      {legend && legend.length > 1 ? (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2" aria-label="Legend">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span
                className={cn(l.shape === "line" ? "h-0.5 w-3.5 rounded-full" : "size-2.5 rounded-[3px]")}
                style={{ background: l.color }}
                aria-hidden
              />
              {l.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

type TooltipPayload = { name?: string; value?: number | string; color?: string; dataKey?: string | number; payload?: Record<string, unknown> };

/** Recharts tooltip content in our surface tokens. Text stays in text inks; colour rides the swatch. */
export function ChartTooltip({
  active,
  payload,
  label,
  format,
  title,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string | number;
  format?: (v: number, key: string) => string;
  title?: (label: string | number | undefined, payload: TooltipPayload[]) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="min-w-36 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-ink">{title ? title(label, payload) : label}</p>
      <ul className="space-y-1">
        {payload.map((p) => (
          <li key={String(p.dataKey)} className="flex items-center justify-between gap-4 text-ink-2">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ background: p.color }} aria-hidden />
              {p.name}
            </span>
            <span className="font-medium tabular-nums text-ink">
              {format ? format(Number(p.value ?? 0), String(p.dataKey)) : Number(p.value ?? 0).toLocaleString("en-IN")}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Accessible data table behind a <details> — every chart has a table view. */
export function TableView({ caption, columns, rows }: { caption: string; columns: string[]; rows: Array<Array<string | number>> }) {
  return (
    <details className="group mt-3 text-xs">
      <summary className="cursor-pointer select-none text-ink-3 hover:text-ink" data-sound="off">
        View as table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-line">
        <table className="w-full text-left tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-surface-2 text-ink-2">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="px-3 py-1.5 font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {r.map((c, j) => (
                  <td key={j} className="px-3 py-1.5 text-ink-2">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const compact = (v: number) =>
  v >= 10_000 ? `${(v / 1000).toFixed(v >= 100_000 ? 0 : 1)}K` : Math.round(v).toLocaleString("en-IN");
