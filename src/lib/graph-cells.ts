import type { GraphCell } from "@/components/activity/contribution-graph";

type SummaryLike = {
  weeks: Array<Array<{ date: string; count: number; inRange?: boolean }>>;
  days: Record<string, { count: number; minutes: number; details: Array<{ type: string; description: string; minutes: number; bandName?: string | null }> }>;
};

/** ActivitySummary (server) → ContributionGraph cells (client, serialisable). */
export function toGraphCells(summary: SummaryLike): GraphCell[] {
  const out: GraphCell[] = [];
  for (const week of summary.weeks) {
    for (const c of week) {
      if (c.inRange === false) continue;
      const day = summary.days[c.date];
      out.push({
        date: c.date,
        count: c.count,
        minutes: day?.minutes ?? 0,
        details: day?.details.map((d) => ({ type: d.type, description: d.description, minutes: d.minutes, bandName: d.bandName ?? null })),
      });
    }
  }
  return out;
}
