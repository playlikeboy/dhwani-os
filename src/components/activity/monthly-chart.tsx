"use client";
import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Segmented } from "@/components/ui/form";

type Month = { month: string; label: string; count: number; hours: number };

export function MonthlyChart({ data }: { data: Month[] }) {
  const [metric, setMetric] = React.useState<"count" | "hours">("count");
  const rows = data.map((m) => ({ ...m, short: m.label.split(" ")[0] }));
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Segmented
          aria-label="Chart metric"
          value={metric}
          onChange={setMetric}
          options={[
            { value: "count", label: "Sessions" },
            { value: "hours", label: "Hours" },
          ]}
        />
      </div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="3 4" />
            <XAxis dataKey="short" tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 11 }} />
            <YAxis allowDecimals={metric === "hours"} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 11 }} width={40} />
            <Tooltip
              cursor={{ fill: "var(--surface-2)", radius: 8 }}
              contentStyle={{
                background: "var(--surface)",
                border: "1px solid var(--line)",
                borderRadius: 14,
                color: "var(--ink)",
                fontSize: 13,
              }}
              labelFormatter={(_, p) => (p?.[0]?.payload as Month | undefined)?.label ?? ""}
              formatter={(v) => [metric === "count" ? `${v} sessions` : `${v} h`, ""]}
              separator=""
            />
            <Bar dataKey={metric} fill="var(--g3)" activeBar={{ fill: "var(--lime)" }} radius={[8, 8, 3, 3]} maxBarSize={34} animationDuration={900} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
