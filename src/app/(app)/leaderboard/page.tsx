import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/primitives";
import { Equalizer } from "@/components/music/art";
import { batchesFor, loadAnalytics, type SearchParams } from "@/components/analytics/data";
import { PeriodFilter } from "@/components/analytics/period-filter";
import { KpiGrid } from "@/components/analytics/kpi";
import { YourStats } from "@/components/analytics/my-stats";
import { LeaderboardSections, PatternSections } from "@/components/analytics/sections";
import { ScoringExplainer } from "@/components/analytics/scoring";
import { SCORE_WEIGHTS } from "@/server/services/analytics";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Leaderboard" };

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireMember();
  const sp = await searchParams;
  const [data, myBatch] = await Promise.all([loadAnalytics(actor, sp), batchesFor([actor.userId])]);
  const o = data.overview;
  const p = data.prevOverview;
  return (
    <div className="space-y-6 md:space-y-8">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-2">
            <Equalizer bars={4} className="h-3 text-lime-text" /> // the charts
          </span>
        }
        title="Leaderboard"
        description="Who’s actually playing. Rankings count verified sessions only — booking the room earns nothing on its own."
        actions={
          <Button asChild data-sound="strum">
            <Link href="/bookings/new">
              <CalendarPlus /> Climb the chart
            </Link>
          </Button>
        }
      />
      <PeriodFilter current={data.filter.kind} label={data.period.label} />

      <YourStats me={data.mine} name={actor.displayName} image={actor.image} batch={myBatch[actor.userId] ?? null} />

      <KpiGrid
        kpis={[
          { label: "Sessions played", value: o.completedSessions, previous: p?.completedSessions, accent: true },
          { label: "Practice hours", value: o.practiceHours, previous: p?.practiceHours, decimals: o.practiceHours % 1 ? 1 : 0 },
          { label: "Room utilisation", value: o.roomUtilization, percent: true, previous: p?.roomUtilization },
          { label: "Active members", value: o.activeMembers, hint: `${o.approvedBands} official bands` },
        ]}
      />

      <LeaderboardSections data={data} />
      <ScoringExplainer weights={SCORE_WEIGHTS} />
      <PatternSections data={data} />
    </div>
  );
}
