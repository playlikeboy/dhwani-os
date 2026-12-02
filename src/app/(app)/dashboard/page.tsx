import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarPlus, Clock3, Flame, Guitar, Megaphone, PartyPopper, Pin, Timer, Trophy, Users } from "lucide-react";
import { db } from "@/db";
import { ContributionGraph } from "@/components/activity/contribution-graph";
import { Countdown } from "@/components/dashboard/countdown";
import { Greeting } from "@/components/dashboard/greeting";
import { Cassette, Equalizer, FloatingNotes, HeadphonesIcon, Vinyl } from "@/components/music/art";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarStack, Badge, Card, CardHeader, EmptyState, Stat, TextLink } from "@/components/ui/primitives";
import { EVENT_TYPE_LABELS } from "@/lib/constants";
import { toGraphCells } from "@/lib/graph-cells";
import { formatDay, formatDuration, formatRange, formatTime, relativeTime } from "@/lib/time";
import { cn, plural } from "@/lib/utils";
import { getMemberActivity, getMemberStats } from "@/server/services/activity-stats";
import { listAnnouncements } from "@/server/services/announcements";
import { listMyBandInbox, listMyBands } from "@/server/services/bands";
import { getRoomStatusNow, listMyBookings } from "@/server/services/bookings";
import { listEvents } from "@/server/services/events";
import { requireMember } from "@/server/session";
import { getKeyStatus, pendingConfirmationsFor } from "@/server/services/keys";
import { KeyStatusCard } from "@/components/keys/key-status-card";
import { ImportantAnnouncementBanner } from "@/components/announcements/important-banner";
import { UpcomingMeetingsCard } from "@/components/meetings/upcoming-meetings-card";
import { listMeetingsForUser } from "@/server/services/meetings";
import { PendingConfirmationCard } from "@/components/keys/key-actions";

export const metadata: Metadata = { title: "Home" };

const STATUS_TONE = { pending: "amber", confirmed: "lime" } as const;

export default async function DashboardPage() {
  const actor = await requireMember();
  const [stats, activity, upcoming, myBands, inbox, rooms, announcements, events, keyStatus, keyPending, meetings] = await Promise.all([
    getMemberStats(db, actor.userId),
    getMemberActivity(db, actor.userId, { range: "6m" }),
    listMyBookings(db, actor.userId, { scope: "upcoming", limit: 6 }),
    listMyBands(db, actor.userId),
    listMyBandInbox(db, actor.userId),
    getRoomStatusNow(db),
    listAnnouncements(db, actor, { limit: 4 }),
    listEvents(db, actor, { scope: "upcoming" }),
    getKeyStatus(db),
    pendingConfirmationsFor(db, actor.userId),
    listMeetingsForUser(db, actor, { scope: "upcoming", limit: 3 }),
  ]);
  const next = upcoming[0];
  const room = rooms[0];
  const isNew = stats.sessionsAttended === 0 && upcoming.length === 0 && myBands.length === 0;
  const cells = toGraphCells(activity);

  return (
    <div className="space-y-6 md:space-y-8">
      <ImportantAnnouncementBanner actor={actor} />
      {/* Hero */}
      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <div className="flex flex-col justify-between gap-6">
          <Greeting name={actor.displayName.split(" ")[0] ?? actor.displayName} />
          {room ? (
            <div className="flex items-center gap-3 text-sm">
              <span
                className={cn(
                  "relative flex size-2.5 rounded-full",
                  room.state === "in_session" ? "bg-coral" : room.state === "free" ? "bg-lime" : "bg-ink-3",
                )}
              >
                {room.state !== "closed" ? (
                  <span className={cn("absolute inset-0 animate-ping rounded-full", room.state === "in_session" ? "bg-coral" : "bg-lime")} />
                ) : null}
              </span>
              <span className="text-ink-2">
                {room.state === "in_session" && room.current ? (
                  <>
                    <b className="text-ink">{room.current.bandName ?? room.current.bookedBy}</b> is jamming in {room.room.name} until{" "}
                    {formatTime(room.current.endsAt)}
                  </>
                ) : room.state === "free" ? (
                  <>
                    {room.room.name} is <b className="text-lime-text">free</b>
                    {room.freeUntil ? ` until ${formatTime(room.freeUntil)}` : " right now"}
                  </>
                ) : room.state === "blocked" ? (
                  <>
                    {room.room.name} is under maintenance{room.block ? ` — ${room.block.reason}` : ""}
                  </>
                ) : (
                  <>{room.room.name} is closed right now (class hours)</>
                )}
              </span>
              {room.state === "in_session" ? <Equalizer bars={4} className="h-3 text-coral" /> : null}
            </div>
          ) : null}
        </div>

        {/* Next session card */}
        <div className="grain relative overflow-hidden rounded-[1.75rem] border border-lime/15 bg-stage bg-[radial-gradient(120%_90%_at_100%_0%,color-mix(in_oklab,var(--lime)_18%,transparent),transparent_60%)] p-5 text-stage-ink shadow-2xl sm:p-6">
          <Vinyl className="pointer-events-none absolute -right-16 -top-16 w-48 opacity-40" spinning={Boolean(next)} />
          {next ? (
            <div className="relative">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-stage-ink/50">Next session</p>
              <p className="mt-3 font-display text-4xl font-semibold tabular-nums tracking-tight text-lime">
                <Countdown to={next.startsAt.toISOString()} />
              </p>
              <p className="mt-3 truncate text-lg font-semibold">{next.title}</p>
              <p className="text-sm text-stage-ink/60">{formatRange(next.startsAt, next.endsAt)}</p>
              <div className="mt-5 flex gap-2">
                <Button asChild size="sm">
                  <Link href={`/bookings/${next.id}`}>Details</Link>
                </Button>
                <Button asChild size="sm" variant="ghost" className="text-stage-ink/80 hover:bg-white/10 hover:text-stage-ink">
                  <Link href="/bookings/new">
                    <CalendarPlus /> Book another
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="relative">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-stage-ink/50">Nothing booked</p>
              <p className="mt-3 max-w-[14rem] font-display text-2xl font-semibold leading-tight">
                The room is calling. Grab a slot.
              </p>
              <Button asChild className="mt-5" data-sound="strum">
                <Link href="/bookings/new">
                  <CalendarPlus /> Quick book
                </Link>
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* Keys — who has the music room keys right now */}
      {keyPending.length > 0 || keyStatus ? (
        <section className="space-y-3" aria-label="Music room keys">
          {keyPending.map((p) => (
            <PendingConfirmationCard key={p.movementId} p={p} />
          ))}
          {keyStatus ? <KeyStatusCard status={keyStatus} me={actor.userId} variant="compact" /> : null}
        </section>
      ) : null}

      {meetings.length > 0 ? <UpcomingMeetingsCard meetings={meetings} /> : null}

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Practice hours" value={stats.practiceHours} icon={<Timer />} accent hint={`${stats.thisMonth.hours}h this month`} />
        <Stat label="Sessions" value={stats.sessionsAttended} icon={<HeadphonesIcon animate={false} className="size-4" />} hint="attended" />
        <Stat label="Streak" value={<span className="inline-flex items-center gap-1">{stats.currentStreak}<Flame className={cn("size-6", stats.currentStreak > 0 ? "animate-bob text-coral" : "text-ink-3")} /></span>} hint={`best ${stats.longestStreak} days`} />
        <Stat label="Bands" value={stats.activeBands} icon={<Guitar />} hint="active" />
        <Stat label="Upcoming" value={stats.upcomingReservations} icon={<Clock3 />} hint="reservations" />
        <Stat label="Events" value={stats.eventParticipation} icon={<PartyPopper />} hint="participated" />
      </section>

      {/* Band inbox */}
      {inbox.total + inbox.myRequests.length > 0 ? (
        <Card className="overflow-hidden border-lime-text/30">
          <CardHeader eyebrow="// band inbox" title={plural(inbox.total, "thing waiting", "things waiting") + " on you"} action={<TextLink href="/bands">Open bands</TextLink>} />
          <ul className="divide-y divide-line px-2 pb-2 pt-3">
            {inbox.invitations.map((i) => (
              <li key={i.id} className="flex items-center gap-3 rounded-xl px-3 py-3">
                <span className="flex size-10 items-center justify-center rounded-xl" style={{ background: i.accentColor ?? "var(--lime)" }}>
                  <Guitar className="size-5 text-black/80" />
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  <b>{i.bandName}</b> invited you to join
                  <span className="block text-xs text-ink-3">{relativeTime(new Date(i.createdAt))}</span>
                </span>
                <Button asChild size="sm">
                  <Link href={`/bands/${i.bandSlug}`}>Respond</Link>
                </Button>
              </li>
            ))}
            {inbox.requestsToDecide.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-xl px-3 py-3">
                <Avatar name={r.displayName} src={r.avatarUrl} />
                <span className="min-w-0 flex-1 text-sm">
                  <b>{r.displayName}</b> wants to join <b>{r.bandName}</b>
                  <span className="block text-xs text-ink-3">{relativeTime(new Date(r.createdAt))}</span>
                </span>
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/bands/${r.bandSlug}?tab=requests`}>Review</Link>
                </Button>
              </li>
            ))}
            {inbox.myRequests.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm text-ink-2">
                <Clock3 className="ml-2 size-4 text-amber" />
                <span className="flex-1">
                  Your request to join <b className="text-ink">{r.bandName}</b> is pending
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          {/* Contribution graph */}
          <Card>
            <CardHeader
              eyebrow="// your rhythm · last 6 months"
              title={
                activity.rangeTotals.activities > 0
                  ? `${plural(activity.rangeTotals.activities, "contribution")} · ${formatDuration(activity.rangeTotals.practiceMinutes)}`
                  : "Your contribution graph"
              }
              action={<TextLink href="/activity">Full history</TextLink>}
            />
            <div className="p-5 pt-4">
              <ContributionGraph cells={cells} from={activity.from} to={activity.to} />
              {activity.rangeTotals.activities === 0 ? (
                <p className="mt-3 text-sm text-ink-3">
                  Squares light up when you <b className="text-ink-2">attend</b> a session — check in at the room or get marked
                  present by an admin. Bookings alone don’t count.
                </p>
              ) : null}
            </div>
          </Card>

          {/* Upcoming sessions */}
          <Card>
            <CardHeader eyebrow="// up next" title="Upcoming sessions" action={<TextLink href="/bookings">All bookings</TextLink>} />
            {upcoming.length === 0 ? (
              <EmptyState
                art={<Cassette className="w-40" />}
                title="Your setlist is empty"
                description="Book the music room for a solo practice or a band rehearsal."
                action={
                  <Button asChild data-sound="strum">
                    <Link href="/bookings/new">
                      <CalendarPlus /> Book a session
                    </Link>
                  </Button>
                }
              />
            ) : (
              <ul className="space-y-1 p-2 pt-3">
                {upcoming.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`/bookings/${b.id}`}
                      className="group flex items-center gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-surface-2"
                    >
                      <span className="flex w-12 shrink-0 flex-col items-center rounded-xl bg-surface-2 py-1.5 text-center group-hover:bg-surface-3">
                        <span className="text-[10px] font-semibold uppercase text-ink-3">{formatDay(b.startsAt).split(" ")[0]?.replace(",", "")}</span>
                        <span className="font-display text-lg font-semibold leading-none">{formatDay(b.startsAt).split(" ")[1]}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{b.title}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {formatTime(b.startsAt)} – {formatTime(b.endsAt)}
                          {b.bandName ? ` · ${b.bandName}` : " · Solo"}
                        </span>
                      </span>
                      <Badge tone={STATUS_TONE[b.status as keyof typeof STATUS_TONE] ?? "neutral"} dot>
                        {b.status}
                      </Badge>
                      <ArrowRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Recent activity */}
          {activity.recent.length > 0 ? (
            <Card>
              <CardHeader eyebrow="// recent" title="Recent activity" />
              <ol className="relative ml-5 space-y-4 border-l border-line p-5 pl-6">
                {activity.recent.slice(0, 6).map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[1.95rem] top-1 size-3 rounded-full border-2 border-surface bg-g3" />
                    <p className="text-sm font-medium">{a.description}</p>
                    <p className="text-xs text-ink-3">
                      {formatDay(new Date(a.occurredAt))} · {formatDuration(a.minutes)}
                      {a.bandName ? ` · ${a.bandName}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          {/* My bands */}
          <Card>
            <CardHeader eyebrow="// my bands" title={myBands.length ? plural(myBands.length, "band") : "No band yet"} action={<TextLink href="/bands">Discover</TextLink>} />
            {myBands.length === 0 ? (
              <EmptyState
                art={<FloatingNotes className="w-36" />}
                title="Find your sound"
                description="Join a band with open positions or start your own."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button asChild size="sm">
                      <Link href="/bands">Browse bands</Link>
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/members?bandmates=1">
                        <Users /> Find bandmates
                      </Link>
                    </Button>
                  </div>
                }
              />
            ) : (
              <ul className="space-y-1 p-2 pt-3">
                {myBands.map((b) => (
                  <li key={b.id}>
                    <Link href={`/bands/${b.slug}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                      <span
                        className="flex size-11 shrink-0 items-center justify-center rounded-xl font-display text-lg font-bold text-black/80"
                        style={{ background: b.accentColor }}
                      >
                        {b.name.slice(0, 1)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 truncate font-medium">
                          {b.name}
                          {b.status === "pending" ? <Badge tone="amber">pending</Badge> : null}
                        </span>
                        <span className="block text-xs capitalize text-ink-3">
                          {b.role.replace("_", "-")} · {b.primaryGenre}
                        </span>
                      </span>
                      <AvatarStack people={b.members.map((m) => ({ name: m.displayName, image: m.avatarUrl }))} max={3} size="xs" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Announcements */}
          <Card id="announcements">
            <CardHeader eyebrow="// the resonance" title="Announcements" />
            {announcements.length === 0 ? (
              <p className="p-5 text-sm text-ink-3">No announcements right now.</p>
            ) : (
              <ul className="space-y-3 p-5 pt-4">
                {announcements.map((a) => (
                  <li
                    key={a.id}
                    className={cn(
                      "rounded-2xl border p-4",
                      a.priority === "important" ? "border-coral/40 bg-coral/5" : "border-line bg-surface-2/40",
                    )}
                  >
                    <p className="flex items-center gap-2 text-xs text-ink-3">
                      {a.pinned ? <Pin className="size-3.5 text-lime-text" /> : <Megaphone className="size-3.5" />}
                      {a.scope === "band" && a.bandName ? <span className="font-medium text-ink-2">{a.bandName}</span> : "Club"}
                      <span>· {relativeTime(new Date(a.createdAt))}</span>
                      {a.priority === "important" ? <Badge tone="coral">Important</Badge> : null}
                    </p>
                    <p className="mt-1.5 font-semibold">{a.title}</p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Events */}
          <Card>
            <CardHeader eyebrow="// on stage" title="Upcoming events" action={<TextLink href="/events">All events</TextLink>} />
            {events.length === 0 ? (
              <p className="p-5 text-sm text-ink-3">No events announced yet. Stay tuned.</p>
            ) : (
              <ul className="space-y-2 p-3 pt-4">
                {events.slice(0, 3).map((e) => (
                  <li key={e.id}>
                    <Link href={`/events/${e.slug}`} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-surface-2">
                      <span
                        className="flex w-14 shrink-0 flex-col items-center rounded-xl py-2 text-black/85"
                        style={{ background: e.accentColor }}
                      >
                        <span className="text-[10px] font-bold uppercase">{formatDay(new Date(e.startsAt)).split(" ")[2] ?? ""}</span>
                        <span className="font-display text-xl font-bold leading-none">{formatDay(new Date(e.startsAt)).split(" ")[1]}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{e.title}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {EVENT_TYPE_LABELS[e.type as keyof typeof EVENT_TYPE_LABELS] ?? e.type} · {e.venue}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {isNew ? (
            <Card className="bg-lime p-5 text-lime-ink">
              <Trophy className="size-6" />
              <p className="mt-3 font-display text-xl font-semibold">Your first week in Dhwani</p>
              <ol className="mt-3 space-y-1.5 text-sm">
                <li>1 · Book a solo practice slot</li>
                <li>2 · Check in at the room to light your first square</li>
                <li>3 · Find a band — or start one</li>
              </ol>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
