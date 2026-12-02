import type { Metadata } from "next";
import Link from "next/link";
import { CalendarPlus, Clock3, ScanLine, Sparkles, Trophy } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { Cassette } from "@/components/music/art";
import { RangeTabs, parseRange } from "@/components/activity/range-tabs";
import { SummaryGraph } from "@/components/activity/summary-graph";
import { MonthlyChart } from "@/components/activity/monthly-chart";
import { ActivityList, ACTIVITY_LABEL } from "@/components/activity/activity-list";
import { StreakFlame } from "@/components/members/streak";
import { RANGE_LABELS } from "@/lib/contribution";
import { requireMember } from "@/server/session";
import { getMemberActivity } from "@/server/services/activity-stats";

export const metadata: Metadata = { title: "Activity" };

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await requireMember();
  const range = parseRange((await searchParams).range);
  const a = await getMemberActivity(db, actor.userId, { range });
  const t = a.totals;
  const byType = Object.entries(a.byType).filter(([, n]) => n > 0);
  const maxType = Math.max(1, ...byType.map(([, n]) => n));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// your sound, over time"
        title="Activity"
        description="Every square is a day you actually showed up and played."
        actions={
          <Button asChild data-sound="strum">
            <Link href="/bookings/new">
              <CalendarPlus /> Book a session
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Current streak"
          value={<StreakFlame days={t.currentStreak} size="lg" />}
          hint={t.currentStreak ? "Keep it alive — play today" : "Play today to start one"}
          accent={t.currentStreak > 0}
          className="col-span-2 lg:col-span-1"
        />
        <Stat label="Longest streak" value={`${t.longestStreak}d`} icon={<Trophy />} />
        <Stat label="Sessions" value={t.sessions} hint="attended, all time" icon={<Sparkles />} />
        <Stat label="Practice" value={`${t.practiceHours}h`} icon={<Clock3 />} />
        <Stat
          label="Best month"
          value={t.mostActiveMonth ? t.mostActiveMonth.label.split(" ")[0] : "—"}
          hint={t.mostActiveMonth ? `${t.mostActiveMonth.count} activities · ${t.mostActiveMonth.label.split(" ")[1]}` : "Not yet"}
          className="col-span-2 lg:col-span-1"
        />
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="label-mono">// contribution graph</p>
            <h2 className="text-lg font-semibold">
              {a.rangeTotals.activities} activities · {Math.round((a.rangeTotals.practiceMinutes / 60) * 10) / 10}h ·{" "}
              {a.rangeTotals.activeDays} active days
              <span className="font-normal text-ink-3"> — {range === "all" ? "all time" : `last ${RANGE_LABELS[range]}`}</span>
            </h2>
          </div>
          <RangeTabs value={range} />
        </div>
        <SummaryGraph summary={a} />
        <p className="mt-4 flex items-start gap-2 rounded-xl bg-surface-2 p-3 text-xs text-ink-2">
          <ScanLine className="mt-0.5 size-4 shrink-0 text-lime-text" />
          Only verified activity counts: check in at the room (scan the QR) or have an admin confirm your attendance.
          Reservations alone — and cancelled or missed sessions — never fill a square.
        </p>
      </Card>

      {t.activities === 0 ? (
        <Card>
          <EmptyState
            art={<Cassette className="w-48" title="BLANK TAPE" />}
            title="Your tape is still blank"
            description="Book the music room, show up, and check in with the room code. Your first green square is one session away."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button asChild data-sound="strum">
                  <Link href="/bookings/new">Book the room</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/check-in">I’m in the room</Link>
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <Card className="p-5">
            <p className="label-mono">// last 12 months</p>
            <h2 className="text-lg font-semibold">Monthly rhythm</h2>
            <MonthlyChart data={a.monthly} />
          </Card>
          <Card className="p-5">
            <p className="label-mono">// mix</p>
            <h2 className="mb-4 text-lg font-semibold">By type</h2>
            <ul className="space-y-3">
              {byType.map(([type, n]) => (
                <li key={type}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{ACTIVITY_LABEL[type] ?? type}</span>
                    <span className="tabular-nums text-ink-3">{n}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full origin-left animate-[rise_.6s_ease-out] rounded-full bg-g3" style={{ width: `${(n / maxType) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {a.recent.length > 0 ? (
        <Card>
          <CardHeader eyebrow="// timeline" title="Recent activity" />
          <div className="p-3 sm:p-4">
            <ActivityList items={a.recent} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}
