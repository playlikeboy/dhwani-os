import { ContributionGraph, type GraphCell } from "./contribution-graph";
import type { ActivitySummary } from "@/server/services/activity-stats";

/** Adapt an ActivitySummary (server) to the interactive ContributionGraph (client). */
export function SummaryGraph({ summary, compact }: { summary: ActivitySummary; compact?: boolean }) {
  const cells: GraphCell[] = Object.entries(summary.days).map(([date, d]) => ({
    date,
    count: d.count,
    minutes: d.minutes,
    details: d.details.map((x) => ({ type: x.type, description: x.description, minutes: x.minutes, bandName: x.bandName ?? null })),
  }));
  return <ContributionGraph cells={cells} from={summary.from} to={summary.to} compact={compact} />;
}
