"use client";
import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Flame, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, BatchBadge } from "@/components/ui/primitives";
import { CHART_VARS } from "./chart-kit";
import { cn } from "@/lib/utils";

export type MyStats = {
  sessions: number;
  practiceHours: number;
  events: number;
  activeDays: number;
  longestStreak: number;
  noShows: number;
  score: number;
  rank: number | null;
  rankedMembers: number;
  byWeekday: Array<{ weekday: number; label: string; sessions: number; hours: number }>;
  bandSplit: Array<{ bandId: string | null; name: string; sessions: number; hours: number }>;
};

const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function YourStats({ me, name, image, batch }: { me: MyStats; name: string; image: string | null; batch: string | null }) {
  const maxDay = Math.max(1, ...me.byWeekday.map((d) => d.sessions));
  const totalSplit = me.bandSplit.reduce((s, b) => s + b.sessions, 0);
  const percentile = me.rank && me.rankedMembers > 0 ? Math.max(1, Math.round((me.rank / me.rankedMembers) * 100)) : null;
  return (
    <section className={cn("grain relative overflow-hidden rounded-[1.5rem] border border-line bg-[#0b0b0a] p-5 text-[#f3efe2] sm:p-6", CHART_VARS)}>
      <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-lime/20 blur-3xl" />
      <div className="relative grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="flex items-center gap-3">
            <Avatar name={name} src={image} size="lg" />
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f3efe2]/50">// your stats</p>
              <p className="flex items-center gap-2 font-display text-2xl font-semibold">
                {name} <BatchBadge value={batch} />
              </p>
            </div>
          </div>
          {me.rank ? (
            <div className="mt-6 flex items-end gap-4">
              <motion.p
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 240, damping: 16 }}
                className="font-display text-7xl font-bold leading-none text-[#c6f432]"
              >
                #{me.rank}
              </motion.p>
              <p className="pb-2 text-sm text-[#f3efe2]/70">
                of {me.rankedMembers} active musicians
                {percentile !== null && percentile <= 25 ? (
                  <span className="mt-0.5 flex items-center gap-1 font-medium text-[#c6f432]">
                    <Trophy className="size-3.5" /> Top {percentile}%
                  </span>
                ) : null}
              </p>
            </div>
          ) : (
            <div className="mt-6">
              <p className="font-display text-3xl font-semibold">Not ranked yet</p>
              <p className="mt-1 text-sm text-[#f3efe2]/60">Check in to one session this period to get on the board.</p>
              <Button asChild size="sm" className="mt-4" data-sound="strum">
                <Link href="/bookings/new">Book the room</Link>
              </Button>
            </div>
          )}
          <dl className="mt-6 grid grid-cols-3 gap-3 text-center">
            {[
              { l: "Sessions", v: me.sessions },
              { l: "Hours", v: me.practiceHours },
              { l: "Score", v: me.score },
              { l: "Active days", v: me.activeDays },
              { l: "Best streak", v: me.longestStreak, icon: true },
              { l: "Events", v: me.events },
            ].map((s) => (
              <div key={s.l} className="rounded-2xl bg-[#f3efe2]/5 px-2 py-3">
                <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#f3efe2]/50">{s.l}</dt>
                <dd className="mt-1 flex items-center justify-center gap-1 font-display text-2xl font-semibold">
                  {s.icon && s.v > 0 ? <Flame className="size-4 animate-bob text-coral" aria-hidden /> : null}
                  {s.v}
                </dd>
              </div>
            ))}
          </dl>
          {me.noShows > 0 ? (
            <p className="mt-3 text-xs text-coral">
              {me.noShows} no-show{me.noShows === 1 ? "" : "s"} this period cost you {me.noShows * 12} points.
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f3efe2]/50">When you play</p>
            <div className="mt-3 flex h-28 items-end gap-2" role="img" aria-label={me.byWeekday.map((d) => `${d.label} ${d.sessions}`).join(", ")}>
              {ORDER.map((wd, i) => {
                const d = me.byWeekday[wd]!;
                return (
                  <div key={wd} className="flex flex-1 flex-col items-center gap-1.5">
                    <span className="text-[10px] tabular-nums text-[#f3efe2]/60">{d.sessions || ""}</span>
                    <motion.span
                      className="w-full max-w-6 rounded-t-[4px] bg-[var(--s1)]"
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(d.sessions ? 6 : 2, (d.sessions / maxDay) * 80)}px` }}
                      transition={{ delay: 0.2 + i * 0.05, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                      style={{ opacity: d.sessions ? 1 : 0.2 }}
                    />
                    <span className="text-[10px] text-[#f3efe2]/60">{d.label.slice(0, 2)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#f3efe2]/50">Solo vs bands</p>
            {totalSplit === 0 ? (
              <p className="mt-2 text-sm text-[#f3efe2]/60">No sessions in this period.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {me.bandSplit.slice(0, 4).map((b, i) => (
                  <li key={b.bandId ?? "solo"}>
                    <div className="flex justify-between text-xs">
                      <span className="text-[#f3efe2]/80">{b.name}</span>
                      <span className="tabular-nums text-[#f3efe2]/60">
                        {b.sessions} · {b.hours}h
                      </span>
                    </div>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[#f3efe2]/10">
                      <motion.span
                        className="block h-full rounded-full bg-[#c6f432]"
                        initial={{ width: 0 }}
                        animate={{ width: `${(b.sessions / totalSplit) * 100}%` }}
                        transition={{ delay: 0.3 + i * 0.08, duration: 0.7 }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
