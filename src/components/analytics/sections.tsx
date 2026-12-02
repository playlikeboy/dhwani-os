import { Card, CardHeader } from "@/components/ui/primitives";
import { SCORE_WEIGHTS } from "@/server/services/analytics";
import type { AnalyticsData } from "./data";
import { HourChart, Heatmap, HoursChart, OutcomeBar, TrendsChart, UtilizationGauge, WeekdayChart } from "./charts";
import { BandLeaderboard, Highlights, MemberPodium } from "./leaderboards";

/** Charts shared by the member leaderboard and the admin analytics pages. */
export function PatternSections({ data }: { data: AnalyticsData }) {
  const o = data.overview;
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <TrendsChart data={data.trends} />
        <UtilizationGauge value={o.roomUtilization} bookedHours={o.bookedHours} availableHours={o.availableHours} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <HoursChart data={data.trends} />
        <OutcomeBar
          total={o.totalBookings}
          attended={o.completedSessions}
          cancelled={o.cancelledBookings}
          noShows={o.noShows}
          cancellationRate={o.cancellationRate}
          noShowRate={o.noShowRate}
        />
      </div>
      <Heatmap heatmap={data.patterns.heatmap} attended={data.patterns.attendedHeatmap} />
      <div className="grid gap-4 lg:grid-cols-2">
        <WeekdayChart data={data.patterns.byWeekday} />
        <HourChart data={data.patterns.byHour} />
      </div>
    </>
  );
}

export function LeaderboardSections({ data }: { data: AnalyticsData }) {
  const h = data.highlights;
  const items = [
    { key: "active", title: "Most active", metric: h.mostActive ? `${h.mostActive.score} pts` : "", member: h.mostActive },
    { key: "hours", title: "Most hours", metric: h.mostHours ? `${h.mostHours.practiceHours}h played` : "", member: h.mostHours },
    {
      key: "attendance",
      title: "Highest attendance",
      metric: h.highestAttendance ? `${h.highestAttendance.sessions} sessions` : "",
      member: h.highestAttendance,
    },
    {
      key: "consistent",
      title: "Most consistent",
      metric: h.mostConsistent ? `${h.mostConsistent.longestStreak}-day streak` : "",
      member: h.mostConsistent,
    },
    {
      key: "collab",
      title: "Most collaborative",
      metric: h.mostCollaborative ? `${h.mostCollaborative.collaborators + h.mostCollaborative.bands} collaborators` : "",
      member: h.mostCollaborative,
    },
  ];
  return (
    <>
      <Highlights items={items} byRole={h.byRole} batches={data.batches} />
      <div className="grid gap-4 2xl:grid-cols-[1fr_1.35fr]">
        <Card className="min-w-0 p-5">
          <CardHeader eyebrow="// top musicians" title="Member leaderboard" className="mb-6 px-0 pt-0" />
          <MemberPodium rows={data.members} weights={SCORE_WEIGHTS} />
        </Card>
        <Card className="min-w-0 p-5">
          <CardHeader
            eyebrow="// band chart"
            title="Band leaderboard"
            className="mb-4 px-0 pt-0"
            action={<span className="text-xs text-ink-3">Booked ≠ played</span>}
          />
          <BandLeaderboard rows={data.bands} weights={SCORE_WEIGHTS} />
        </Card>
      </div>
    </>
  );
}
