import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/primitives";
import { loadAnalytics, type SearchParams } from "@/components/analytics/data";
import { PeriodFilter } from "@/components/analytics/period-filter";
import { KpiGrid } from "@/components/analytics/kpi";
import { LeaderboardSections, PatternSections } from "@/components/analytics/sections";
import { ScoringExplainer } from "@/components/analytics/scoring";
import { SCORE_WEIGHTS } from "@/server/services/analytics";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Analytics" };

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireAdmin("analytics.view");
  const sp = await searchParams;
  const data = await loadAnalytics(actor, sp);
  const o = data.overview;
  const p = data.prevOverview;
  const qs = new URLSearchParams();
  qs.set("period", data.filter.kind);
  if (data.filter.kind === "custom") {
    qs.set("from", data.filter.from);
    qs.set("to", data.filter.to);
  }
  const exportHref = (kind: string) => `/admin/analytics/export/${kind}?${qs.toString()}`;
  return (
    <div className="space-y-6 md:space-y-8">
      <PageHeader
        eyebrow="// club analytics"
        title="Analytics"
        description="Every number here is computed from real bookings, check-ins and activity records."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/admin/analytics/report">
                <FileText /> Semester report
              </Link>
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <PeriodFilter current={data.filter.kind} label={data.period.label} />
        <div className="flex flex-wrap gap-2" aria-label="Export CSV">
          {[
            { k: "bookings", l: "Bookings" },
            { k: "members", l: "Members" },
            { k: "activity", l: "Activity" },
          ].map((e) => (
            <Button key={e.k} asChild variant="secondary" size="sm" data-sound="off">
              <a href={exportHref(e.k)} download>
                <Download /> {e.l} CSV
              </a>
            </Button>
          ))}
        </div>
      </div>

      <KpiGrid
        kpis={[
          { label: "Active members", value: o.activeMembers, accent: true },
          { label: "Approved bands", value: o.approvedBands },
          { label: "Total bookings", value: o.totalBookings, previous: p?.totalBookings, hint: `${o.upcomingBookings} upcoming` },
          { label: "Completed sessions", value: o.completedSessions, previous: p?.completedSessions },
          { label: "Practice hours", value: o.practiceHours, previous: p?.practiceHours, decimals: o.practiceHours % 1 ? 1 : 0, hint: `${o.memberHours} person-hours` },
          { label: "Room utilisation", value: o.roomUtilization, percent: true, previous: p?.roomUtilization },
          { label: "Cancellation rate", value: o.cancellationRate, percent: true, previous: p?.cancellationRate, upIsGood: false },
          { label: "No-show rate", value: o.noShowRate, percent: true, previous: p?.noShowRate, upIsGood: false },
          { label: "Event participants", value: o.eventParticipation, previous: p?.eventParticipation, hint: `${o.eventsHeld} events held` },
        ]}
      />
      {!data.hasPrevious ? null : (
        <p className="-mt-3 text-xs text-ink-3">Deltas compare with the same length of time just before this period.</p>
      )}

      {data.topBooking ? (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
              <Repeat className="size-5" />
            </span>
            <div>
              <p className="label-mono">// books the room most</p>
              <p className="mt-1 text-lg font-semibold">
                <Link href={`/bands/${data.topBooking.slug}`} className="hover:underline">
                  {data.topBooking.name}
                </Link>
              </p>
              <p className="text-sm text-ink-3">
                A booking statistic, not a ranking: {data.topBooking.bookingCount} bookings, {data.topBooking.attendedSessions} actually attended
                {data.topBooking.bookingCount > 0
                  ? ` (${Math.round((data.topBooking.attendedSessions / data.topBooking.bookingCount) * 100)}% follow-through)`
                  : ""}
                .
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <PatternSections data={data} />
      <LeaderboardSections data={data} />
      <ScoringExplainer weights={SCORE_WEIGHTS} />
    </div>
  );
}
