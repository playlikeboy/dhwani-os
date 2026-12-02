import Link from "next/link";
import { CalendarClock, Clock3, Guitar, Mail, Pencil, PartyPopper, Shield, Sparkles, Users } from "lucide-react";
import { ClubBadgePill } from "@/components/badges/club-badge";
import { Avatar, BatchBadge, Badge, Card, CardHeader, EmptyState, Stat } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Equalizer, RoleIcon } from "@/components/music/art";
import { RangeTabs } from "@/components/activity/range-tabs";
import { SummaryGraph } from "@/components/activity/summary-graph";
import { ActivityList } from "@/components/activity/activity-list";
import { StreakFlame } from "@/components/members/streak";
import { ACADEMIC_YEARS, EXPERIENCE_LABELS, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { ROLE_LABEL } from "@/lib/permissions";
import { RANGE_LABELS, type ActivityRange } from "@/lib/contribution";
import { formatDay, formatRange, formatTime } from "@/lib/time";
import { batchBadge, hueOf } from "@/lib/utils";
import type { MemberProfile } from "@/server/services/directory";
import type { ActivitySummary } from "@/server/services/activity-stats";

export function ProfileView({
  profile,
  activity,
  range,
  adminHref,
}: {
  profile: MemberProfile;
  activity: ActivitySummary;
  range: ActivityRange;
  adminHref?: string | null;
}) {
  const p = profile;
  const hue = hueOf(p.displayName);
  const year = ACADEMIC_YEARS.find((y) => y.value === p.academicYear)?.label;
  const secondary = Array.isArray(p.secondaryRoles) ? p.secondaryRoles : [];
  const roles = [p.primaryRole, ...secondary.filter((r) => r !== p.primaryRole)] as MusicalRole[];
  const instruments = Array.isArray(p.instruments) ? p.instruments : [];
  const genres = Array.isArray(p.genres) ? p.genres : [];
  const badges = Array.isArray(p.badges) ? p.badges : [];
  const bands = Array.isArray(p.bands) ? p.bands : [];
  const events = Array.isArray(p.events) ? p.events : [];
  const recent = Array.isArray(activity.recent) ? activity.recent : [];

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-line bg-surface">
        <div
          className="h-24 w-full border-b border-line/60 sm:h-28"
          style={{
            background: `linear-gradient(125deg, oklch(0.58 0.12 ${hue} / 0.24), color-mix(in oklab, var(--lime) 14%, transparent) 65%, transparent)`,
          }}
          aria-hidden
        />
        <div className="px-5 pb-6 sm:px-8">
          <div className="-mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end">
            <Avatar name={p.displayName} src={p.image} size="xl" className="ring-4 ring-surface" />
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-semibold leading-none sm:text-4xl">{p.displayName}</h1>
                <BatchBadge value={batchBadge(p.entryYear)} className="px-2 py-0.5 text-xs" />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs">
                  <StreakFlame days={p.stats.currentStreak} />
                  <span className="text-ink-3">day streak</span>
                  {p.stats.longestStreak > p.stats.currentStreak ? (
                    <span className="text-ink-3">· best {p.stats.longestStreak}d</span>
                  ) : null}
                </span>
                {p.clubRole !== "member" ? (
                  <Badge tone="outline" className="gap-1">
                    <Shield className="size-3" /> {ROLE_LABEL[p.clubRole] ?? p.clubRole}
                  </Badge>
                ) : null}
              </div>
              <p className="mt-1.5 text-sm text-ink-2">
                {p.fullName !== p.displayName ? `${p.fullName} · ` : ""}
                {[p.department, year].filter(Boolean).join(" · ")}
              </p>
              {badges.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {badges.map((b) => (
                    <ClubBadgePill key={b.id} name={b.name} icon={b.icon} tone={b.tone} note={b.note} size="md" />
                  ))}
                </div>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {roles.map((r, i) => (
                  <Badge key={`${r}-${i}`} tone={i === 0 ? "solid" : "neutral"} className="gap-1.5 py-1">
                    <RoleIcon role={r} className="size-3.5" animate={i === 0} />
                    {ROLE_LABELS[r] ?? r}
                  </Badge>
                ))}
                <Badge tone="outline">{EXPERIENCE_LABELS[p.experienceLevel] ?? p.experienceLevel}</Badge>
                {p.lookingForBand ? <Badge tone="coral">Open to joining a band</Badge> : null}
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              {p.isSelf ? (
                <Button asChild variant="outline">
                  <Link href="/profile/edit">
                    <Pencil /> Edit profile
                  </Link>
                </Button>
              ) : null}
              {adminHref ? (
                <Button asChild variant="ghost">
                  <Link href={adminHref}>
                    <Shield /> Admin view
                  </Link>
                </Button>
              ) : null}
            </div>
          </div>
          {p.bio ? <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-ink-2">“{p.bio}”</p> : null}
          {instruments.length > 0 || genres.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {instruments.map((i) => (
                <Badge key={i} tone="sage">
                  {i}
                </Badge>
              ))}
              {genres.map((g) => (
                <Badge key={g} tone="outline">
                  {g}
                </Badge>
              ))}
            </div>
          ) : null}
          {p.contact ? (
            <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="size-3.5" /> {p.contact.email}
              </span>
              {p.contact.collegeEmail ? <span>{p.contact.collegeEmail}</span> : null}
              <span>Visible only to you{p.isSelf ? "" : " and admins"}</span>
            </p>
          ) : null}
        </div>
      </section>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Streak" value={<StreakFlame days={p.stats.currentStreak} size="lg" />} hint={`Best ${p.stats.longestStreak} days`} accent={p.stats.currentStreak > 0} />
        <Stat label="Sessions" value={p.stats.sessionsAttended} hint="attended" icon={<Sparkles />} />
        <Stat label="Practice" value={`${p.stats.practiceHours}h`} hint={`${p.stats.thisMonth.hours}h this month`} icon={<Clock3 />} />
        <Stat label="Bands" value={p.stats.activeBands} icon={<Guitar />} />
        <Stat label="Events" value={p.stats.eventParticipation} icon={<PartyPopper />} className="col-span-2 md:col-span-1" />
      </div>

      {/* Graph */}
      <Card className="p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-medium text-ink-3">Contribution graph</p>
            <h2 className="text-lg font-semibold">
              {activity.rangeTotals.activities} verified {activity.rangeTotals.activities === 1 ? "activity" : "activities"}
              <span className="font-normal text-ink-3"> in {range === "all" ? "all time" : `the last ${RANGE_LABELS[range]}`}</span>
            </h2>
          </div>
          <RangeTabs value={range} />
        </div>
        <SummaryGraph summary={activity} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader title="Recent activity" />
          <div className="p-3 sm:p-4">
            {recent.length ? (
              <ActivityList items={recent.slice(0, 10)} />
            ) : (
              <EmptyState
                art={<Equalizer bars={5} className="h-8" playing={false} />}
                title="No verified sessions yet"
                description="Activity appears here after a session is checked in or confirmed by an admin."
              />
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={bands.length ? "Bands" : "No band yet"} />
            <div className="space-y-2 p-4">
              {bands.length === 0 ? (
                <p className="text-sm text-ink-3">{p.isSelf ? "Find one on the Bands page or start your own." : "Not in an official band right now."}</p>
              ) : (
                bands.map((b) => (
                  <Link key={b.id} href={`/bands/${b.slug}`} className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-surface-2">
                    <span className="flex size-10 items-center justify-center rounded-xl font-display font-bold text-black" style={{ background: b.accentColor }}>
                      {b.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{b.name}</span>
                      <span className="text-xs capitalize text-ink-3">{b.role.replace("_", "-")}</span>
                    </span>
                  </Link>
                ))
              )}
            </div>
          </Card>

          {p.upcomingSessions !== null ? (
            <Card>
              <CardHeader title="Upcoming sessions" />
              <ul className="space-y-1 p-4">
                {p.upcomingSessions.length === 0 ? (
                  <li className="text-sm text-ink-3">Nothing booked.</li>
                ) : (
                  p.upcomingSessions.slice(0, 5).map((s) => (
                    <li key={s.id} className="flex items-center gap-3 rounded-xl p-1.5">
                      <CalendarClock className="size-4 shrink-0 text-lime-text" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{s.bandName ?? s.title}</span>
                        <span className="text-xs text-ink-3">{formatRange(s.startsAt, s.endsAt)}</span>
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Events" />
            <ul className="space-y-1 p-4">
              {events.length === 0 ? (
                <li className="text-sm text-ink-3">No events yet.</li>
              ) : (
                events.slice(0, 6).map((e) => (
                  <li key={`${e.id}-${e.role}`}>
                    <Link href={`/events/${e.slug}`} className="flex items-center gap-3 rounded-xl p-1.5 hover:bg-surface-2">
                      <Users className="size-4 shrink-0 text-coral" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{e.title}</span>
                        <span className="text-xs capitalize text-ink-3">
                          {e.role} · {formatDay(e.startsAt)}, {formatTime(e.startsAt)}
                        </span>
                      </span>
                      {e.attended ? <Badge tone="lime">Attended</Badge> : null}
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
