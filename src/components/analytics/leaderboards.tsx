"use client";
import * as React from "react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, Crown, Info, Sparkles } from "lucide-react";
import { Avatar, BatchBadge, EmptyState } from "@/components/ui/primitives";
import { RoleIcon, Equalizer } from "@/components/music/art";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { cn } from "@/lib/utils";

export type Weights = {
  session: number;
  hour: number;
  activeDay: number;
  streakDay: number;
  consistency: number;
  event: number;
  collaborator: number;
  noShowPenalty: number;
};

function Movement({ rank, prev }: { rank: number; prev: number | null }) {
  if (prev === null)
    return (
      <span className="text-[10px] font-semibold uppercase tracking-wide text-lime-text" title="New this period">
        new
      </span>
    );
  const d = prev - rank;
  if (d === 0) return <span className="text-[11px] text-ink-3" title="Same rank as last period">–</span>;
  return d > 0 ? (
    <span className="inline-flex items-center text-[11px] font-semibold text-lime-text" title={`Up ${d} since last period`}>
      <ArrowUp className="size-3" />
      {d}
    </span>
  ) : (
    <span className="inline-flex items-center text-[11px] font-semibold text-coral" title={`Down ${-d} since last period`}>
      <ArrowDown className="size-3" />
      {-d}
    </span>
  );
}

function Breakdown({ lines, total }: { lines: Array<{ label: string; value: number }>; total: number }) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-display text-base font-semibold tabular-nums hover:bg-surface-2"
          aria-label={`Score ${total}, show breakdown`}
        >
          {total}
          <Info className="size-3 text-ink-3" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="left" sideOffset={6} collisionPadding={12} className="z-50 w-60 animate-rise rounded-2xl border border-line bg-surface p-3 text-xs shadow-2xl">
          <p className="label-mono mb-2">Score breakdown</p>
          <ul className="space-y-1">
            {lines.map((l) => (
              <li key={l.label} className="flex justify-between gap-3">
                <span className="text-ink-2">{l.label}</span>
                <span className={cn("tabular-nums font-medium", l.value < 0 ? "text-coral" : "text-ink")}>
                  {l.value > 0 ? "+" : ""}
                  {Math.round(l.value * 10) / 10}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 border-t border-line pt-2 text-ink-3">Bookings alone add nothing. Only verified attendance counts.</p>
          <Popover.Arrow className="fill-surface" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/* ─────────── Bands ─────────── */

export type BandRow = {
  rank: number;
  prevRank: number | null;
  bandId: string;
  name: string;
  slug: string;
  primaryGenre: string;
  accentColor: string;
  memberCount: number;
  bookingCount: number;
  attendedSessions: number;
  attendedHours: number;
  consistency: number;
  activeWeeks: number;
  eventParticipation: number;
  noShows: number;
  score: number;
};

export function BandLeaderboard({ rows, weights }: { rows: BandRow[]; weights: Weights }) {
  if (rows.length === 0)
    return <EmptyState title="No band rehearsals yet" description="Bands appear here after their first attended rehearsal in this period." />;
  const top = Math.max(1, rows[0]!.score);
  const breakdown = (b: BandRow) => [
    { label: `${b.attendedSessions} attended sessions`, value: b.attendedSessions * weights.session },
    { label: `${b.attendedHours}h played`, value: b.attendedHours * weights.hour },
    { label: `${Math.round(b.consistency * 100)}% weeks active`, value: b.consistency * weights.consistency },
    { label: `${b.eventParticipation} events`, value: b.eventParticipation * weights.event },
    { label: `${b.noShows} no-shows`, value: -b.noShows * weights.noShowPenalty },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="text-left text-xs text-ink-3">
            <th scope="col" className="w-14 pb-2 font-medium">#</th>
            <th scope="col" className="pb-2 font-medium">Band</th>
            <th scope="col" className="pb-2 text-right font-medium" title="Reservations made — shown for context, not scored">Booked</th>
            <th scope="col" className="pb-2 text-right font-medium">Attended</th>
            <th scope="col" className="pb-2 text-right font-medium">Hours</th>
            <th scope="col" className="pb-2 pl-4 font-medium">Consistency</th>
            <th scope="col" className="pb-2 text-right font-medium">No-shows</th>
            <th scope="col" className="pb-2 text-right font-medium">Score</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((b, i) => (
            <motion.tr
              key={b.bandId}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04, duration: 0.35 }}
              className="group border-t border-line"
            >
              <td className="py-3">
                <span className="flex items-center gap-1.5">
                  <span className={cn("font-display text-lg font-semibold", i === 0 && "text-lime-text")}>{b.rank}</span>
                  <Movement rank={b.rank} prev={b.prevRank} />
                </span>
              </td>
              <td className="py-3">
                <Link href={`/bands/${b.slug}`} className="flex items-center gap-3">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl font-display text-sm font-bold text-[#0b0b0a]"
                    style={{ background: b.accentColor }}
                    aria-hidden
                  >
                    {b.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 truncate font-semibold group-hover:underline">
                      {b.name}
                      {i === 0 ? <Crown className="size-3.5 text-amber" aria-label="Top band" /> : null}
                    </span>
                    <span className="block truncate text-xs text-ink-3">
                      {b.primaryGenre} · {b.memberCount} members
                    </span>
                  </span>
                </Link>
              </td>
              <td className="py-3 text-right text-ink-3">{b.bookingCount}</td>
              <td className="py-3 text-right font-semibold">{b.attendedSessions}</td>
              <td className="py-3 text-right">{b.attendedHours}</td>
              <td className="py-3 pl-4">
                <span className="flex items-center gap-2">
                  <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3">
                    <motion.span
                      className="block h-full rounded-full bg-[var(--s1)]"
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.round(b.consistency * 100)}%` }}
                      transition={{ duration: 0.8, delay: 0.1 + i * 0.04 }}
                    />
                  </span>
                  <span className="text-xs text-ink-3">{Math.round(b.consistency * 100)}%</span>
                </span>
              </td>
              <td className={cn("py-3 text-right", b.noShows > 0 ? "font-semibold text-coral" : "text-ink-3")}>{b.noShows}</td>
              <td className="py-3 text-right">
                <span className="flex items-center justify-end gap-2">
                  <span className="hidden h-1 w-12 overflow-hidden rounded-full bg-surface-3 sm:block" aria-hidden>
                    <span className="block h-full rounded-full bg-ink-3" style={{ width: `${Math.max(0, (b.score / top) * 100)}%` }} />
                  </span>
                  <Breakdown lines={breakdown(b)} total={b.score} />
                </span>
              </td>
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ─────────── Members ─────────── */

export type MemberRow = {
  rank: number;
  prevRank: number | null;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  primaryRole: MusicalRole;
  batch: string | null;
  sessions: number;
  practiceHours: number;
  events: number;
  activeDays: number;
  longestStreak: number;
  collaborators: number;
  bands: number;
  noShows: number;
  score: number;
};

const memberBreakdown = (m: MemberRow, w: Weights) => [
  { label: `${m.sessions} sessions`, value: m.sessions * w.session },
  { label: `${m.practiceHours}h practice`, value: m.practiceHours * w.hour },
  { label: `${m.activeDays} active days`, value: m.activeDays * w.activeDay },
  { label: `${m.longestStreak}-day streak`, value: m.longestStreak * w.streakDay },
  { label: `${m.events} events`, value: m.events * w.event },
  { label: `${m.collaborators + m.bands} collaborators & bands`, value: (m.collaborators + m.bands) * w.collaborator },
  { label: `${m.noShows} no-shows`, value: -m.noShows * w.noShowPenalty },
];

const PODIUM = [
  { place: 2, h: "h-24", delay: 0.15, ring: "ring-[#b9b5a6]" },
  { place: 1, h: "h-32", delay: 0, ring: "ring-lime" },
  { place: 3, h: "h-16", delay: 0.3, ring: "ring-[#c98b4a]" },
];

export function MemberPodium({ rows, weights }: { rows: MemberRow[]; weights: Weights }) {
  if (rows.length === 0)
    return (
      <EmptyState
        title="The stage is empty"
        description="Check in to a session and you could be the first name up here."
        art={<Equalizer bars={5} className="h-8 text-lime-text" />}
      />
    );
  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);
  const best = Math.max(1, rows[0]!.score);
  return (
    <div>
      <div className="mx-auto grid max-w-lg grid-cols-3 items-end gap-2 sm:gap-4">
        {PODIUM.map((p) => {
          const m = top3[p.place - 1];
          if (!m) return <span key={p.place} />;
          return (
            <div key={m.userId} className="flex flex-col items-center text-center">
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.8 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ delay: p.delay + 0.4, type: "spring", stiffness: 260, damping: 18 }}
                className="relative mb-2"
              >
                {p.place === 1 ? <Crown className="absolute -top-5 left-1/2 size-5 -translate-x-1/2 text-amber" aria-hidden /> : null}
                <Link href={`/members/${m.userId}`} aria-label={`${m.displayName}, rank ${m.rank}`}>
                  <Avatar name={m.displayName} src={m.avatarUrl} size={p.place === 1 ? "lg" : "md"} className={cn("ring-4", p.ring)} />
                </Link>
              </motion.div>
              <p className="flex max-w-full items-center gap-1 truncate text-sm font-semibold">
                <span className="truncate">{m.displayName}</span>
              </p>
              <span className="mb-1 flex items-center gap-1 text-[11px] text-ink-3">
                <RoleIcon role={m.primaryRole} className="size-3.5" animate={false} />
                <BatchBadge value={m.batch} />
              </span>
              <motion.div
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ delay: p.delay, duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                style={{ originY: 1 }}
                className={cn(
                  "flex w-full flex-col items-center justify-start rounded-t-2xl pt-2",
                  p.h,
                  p.place === 1 ? "bg-lime text-lime-ink" : "bg-surface-2",
                )}
              >
                <span className="font-display text-2xl font-bold">{p.place}</span>
                <span className="text-[11px] font-medium opacity-80">{m.score} pts</span>
              </motion.div>
            </div>
          );
        })}
      </div>
      {rest.length > 0 ? (
        <ol className="mt-6 divide-y divide-line" start={4}>
          {rest.map((m, i) => (
            <motion.li
              key={m.userId}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.04 }}
              className="flex items-center gap-3 py-2.5"
            >
              <span className="flex w-10 items-center gap-1">
                <span className="font-display font-semibold tabular-nums">{m.rank}</span>
                <Movement rank={m.rank} prev={m.prevRank} />
              </span>
              <Link href={`/members/${m.userId}`} className="flex min-w-0 flex-1 items-center gap-2.5">
                <Avatar name={m.displayName} src={m.avatarUrl} size="sm" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                    <span className="truncate">{m.displayName}</span>
                    <BatchBadge value={m.batch} />
                  </span>
                  <span className="block truncate text-xs text-ink-3">
                    {ROLE_LABELS[m.primaryRole]} · {m.sessions} sessions · {m.practiceHours}h
                    {m.noShows > 0 ? <span className="text-coral"> · {m.noShows} no-show</span> : null}
                  </span>
                </span>
              </Link>
              <span className="hidden h-1 w-20 overflow-hidden rounded-full bg-surface-3 sm:block" aria-hidden>
                <motion.span
                  className="block h-full rounded-full bg-[var(--s1)]"
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(0, (m.score / best) * 100)}%` }}
                  transition={{ duration: 0.7 }}
                />
              </span>
              <Breakdown lines={memberBreakdown(m, weights)} total={m.score} />
            </motion.li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/* ─────────── Highlights ─────────── */

type HighlightMember = { userId: string; displayName: string; avatarUrl: string | null; primaryRole: MusicalRole } & Record<string, unknown>;

export function Highlights({
  items,
  byRole,
  batches,
}: {
  items: Array<{ key: string; title: string; metric: string; member: HighlightMember | null }>;
  byRole: Array<{ role: MusicalRole; label: string; member: HighlightMember & { score: number } }>;
  batches: Record<string, string | null>;
}) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {items.map((h, i) => (
          <motion.div
            key={h.key}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.06 }}
            className={cn("card min-w-0 p-4", i === 0 && "col-span-2 border-transparent bg-ink text-bg lg:col-span-1")}
          >
            <p className={cn("label-mono flex items-center gap-1.5", i === 0 && "!text-bg/60")}>
              {i === 0 ? <Sparkles className="size-3" /> : null}
              {h.title}
            </p>
            {h.member ? (
              <Link href={`/members/${h.member.userId}`} className="mt-3 flex items-center gap-2.5">
                <Avatar name={h.member.displayName} src={h.member.avatarUrl} size="md" />
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 truncate font-semibold">
                    <span className="truncate">{h.member.displayName}</span>
                    <BatchBadge value={batches[h.member.userId] ?? null} />
                  </span>
                  <span className={cn("block text-xs", i === 0 ? "text-bg/60" : "text-ink-3")}>{h.metric}</span>
                </span>
              </Link>
            ) : (
              <p className={cn("mt-3 text-sm", i === 0 ? "text-bg/60" : "text-ink-3")}>Up for grabs</p>
            )}
          </motion.div>
        ))}
      </div>
      {byRole.length > 0 ? (
        <div>
          <p className="label-mono mb-3">// top of each section</p>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            {byRole.map((r) => (
              <Link
                key={r.role}
                href={`/members/${r.member.userId}`}
                className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2 transition-colors hover:border-lime-text/50"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-lime/15 text-lime-text">
                  <RoleIcon role={r.role} className="size-5" />
                </span>
                <span>
                  <span className="block text-[11px] text-ink-3">{r.label}</span>
                  <span className="block text-sm font-semibold">{r.member.displayName}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
