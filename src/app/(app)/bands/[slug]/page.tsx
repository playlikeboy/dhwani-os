import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus, Clock, Crown, History, Camera, Music2, Users, Play } from "lucide-react";
import { db } from "@/db";
import { ContributionGraph, type GraphCell } from "@/components/activity/contribution-graph";
import { BandCover } from "@/components/bands/band-cover";
import { InvitationButtons, LeaveBandButton, RequestJoinButton, WithdrawRequestButton } from "@/components/bands/join-controls";
import { BAND_ROLE_LABEL, BAND_STATUS_META, HISTORY_LABEL } from "@/components/bands/labels";
import { ManagePanel } from "@/components/bands/manage-panel";
import { Equalizer, RoleIcon } from "@/components/music/art";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, CardHeader, EmptyState, Stat } from "@/components/ui/primitives";
import { ROLE_LABELS } from "@/lib/constants";
import { formatDay, formatDuration, formatRange, relativeTime } from "@/lib/time";
import { AppError } from "@/server/errors";
import { getBandActivity } from "@/server/services/activity-stats";
import { getBandBookingHistory, getBandBySlug } from "@/server/services/bands";
import { requireMember } from "@/server/session";

type Params = Promise<{ slug: string }>;

async function load(slug: string) {
  const actor = await requireMember();
  try {
    return { actor, band: await getBandBySlug(db, actor, slug) };
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) notFound();
    throw err;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  return { title: slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) };
}

const BOOKING_STATUS: Record<string, { label: string; tone: "lime" | "amber" | "danger" | "neutral" | "coral" }> = {
  pending: { label: "Pending", tone: "amber" },
  confirmed: { label: "Confirmed", tone: "lime" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  declined: { label: "Declined", tone: "danger" },
  no_show: { label: "No-show", tone: "coral" },
};

export default async function BandPage({ params }: { params: Params }) {
  const { slug } = await params;
  const { actor, band } = await load(slug);
  const v = band.viewer;
  const insider = Boolean(v.role) || v.canAdmin;
  const [activity, history] = await Promise.all([
    getBandActivity(db, band.id, { range: "1y" }),
    insider ? getBandBookingHistory(db, actor, band.id).catch(() => []) : Promise.resolve([]),
  ]);
  const cells: GraphCell[] = Object.entries(activity.days).map(([date, d]) => ({
    date,
    count: d.count,
    minutes: d.minutes,
    details: d.details.map((x) => ({ type: x.type, description: x.description, minutes: x.minutes, bandName: x.bandName ?? null })),
  }));
  const status = BAND_STATUS_META[band.status];
  const active30 = band.stats.sessionsLast30Days > 0;

  return (
    <div className="space-y-6" style={{ ["--band" as string]: band.accentColor }}>
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[1.75rem] text-[#f3efe2]">
        <BandCover name={band.name} accentColor={band.accentColor} logoUrl={band.logoUrl} className="h-56 sm:h-64" animated={active30} showName={false} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {status ? <Badge tone={band.status === "approved" ? "solid" : status.tone}>{status.label}</Badge> : null}
              {active30 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/40 px-2.5 py-0.5 text-xs font-medium text-[#c6f432] backdrop-blur">
                  <Equalizer bars={4} className="h-3" /> {band.stats.sessionsLast30Days} sessions this month
                </span>
              ) : null}
            </div>
            <h1 className="font-display text-4xl font-semibold leading-none tracking-tight sm:text-6xl">{band.name}</h1>
            {band.tagline ? <p className="mt-2 text-[15px] text-white/75">{band.tagline}</p> : null}
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-black" style={{ background: band.accentColor }}>
                {band.primaryGenre}
              </span>
              {band.secondaryGenres.map((g) => (
                <span key={g} className="rounded-full border border-white/25 px-2.5 py-0.5 text-xs text-white/80">
                  {g}
                </span>
              ))}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {v.canBook ? (
              <Button asChild size="lg" data-sound="strum">
                <Link href={`/bookings/new?band=${band.id}`}>
                  <CalendarPlus /> Book for this band
                </Link>
              </Button>
            ) : null}
            {v.canRequest ? (
              <RequestJoinButton bandId={band.id} bandName={band.name} openRoles={band.openPositions.map((p) => p.role)} size="lg" />
            ) : null}
            {v.requestId ? <WithdrawRequestButton requestId={v.requestId} size="lg" /> : null}
          </div>
        </div>
      </section>

      {/* Pending/suspended explainer */}
      {band.status !== "approved" ? (
        <div className="rounded-2xl border border-amber/40 bg-amber/10 p-4 text-sm text-ink">
          {band.status === "pending"
            ? "This band is waiting for admin approval. Only its members and club admins can see it until then."
            : band.status === "suspended"
              ? "This band is suspended by the club. It can’t book the room or recruit right now."
              : band.status === "rejected"
                ? "This band request wasn’t approved."
                : "This band has been archived. Its history is preserved."}
          {band.decisionReason ? <span className="text-ink-2"> Note: {band.decisionReason}</span> : null}
        </div>
      ) : null}

      {/* Invitation */}
      {v.invitationId ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-coral/10 p-4 sm:flex-row sm:items-center">
          <div className="flex-1 text-sm">
            <p className="font-semibold">You’re invited to join {band.name}!</p>
            {v.invitationMessage ? <p className="mt-0.5 text-ink-2">“{v.invitationMessage}”</p> : null}
          </div>
          <InvitationButtons invitationId={v.invitationId} bandName={band.name} size="md" />
        </div>
      ) : null}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Attended sessions" value={band.stats.sessions} hint="Verified rehearsals" accent />
        <Stat label="Practice hours" value={band.stats.hours} hint="Attended time only" />
        <Stat label="Members" value={band.stats.memberCount} />
        <Stat
          label="Room bookings"
          value={band.stats.bookings}
          hint={band.stats.lastActiveAt ? `Last jam ${relativeTime(new Date(band.stats.lastActiveAt))}` : "No sessions yet"}
        />
      </div>

      {(v.canManage || v.canAdmin) && band.status !== "archived" && band.status !== "rejected" ? <ManagePanel band={band} /> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-6">
          {/* Activity */}
          <Card className="overflow-hidden">
            <CardHeader
              eyebrow="// rehearsal graph · last 12 months"
              title={`${activity.rangeTotals.sessions} sessions · ${formatDuration(activity.rangeTotals.practiceMinutes)}`}
            />
            <div className="overflow-x-auto p-5 pt-4 scrollbar-none">
              <ContributionGraph cells={cells} from={activity.from} to={activity.to} />
            </div>
          </Card>

          {/* About */}
          <Card className="p-5">
            <p className="label-mono mb-2">// liner notes</p>
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{band.description}</p>
            {band.rehearsalInfo ? (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
                <Clock className="mt-0.5 size-4 shrink-0 text-lime-text" /> {band.rehearsalInfo}
              </p>
            ) : null}
            {band.instagramUrl || band.youtubeUrl || band.spotifyUrl ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {band.instagramUrl ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={band.instagramUrl} target="_blank" rel="noopener noreferrer nofollow">
                      <Camera /> Instagram
                    </a>
                  </Button>
                ) : null}
                {band.youtubeUrl ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={band.youtubeUrl} target="_blank" rel="noopener noreferrer nofollow">
                      <Play /> YouTube
                    </a>
                  </Button>
                ) : null}
                {band.spotifyUrl ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={band.spotifyUrl} target="_blank" rel="noopener noreferrer nofollow">
                      <Music2 /> Spotify
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Card>

          {/* Members */}
          <Card>
            <CardHeader eyebrow="// lineup" title={`${band.members.length} ${band.members.length === 1 ? "member" : "members"}`} />
            <ul className="grid gap-2 p-4 sm:grid-cols-2">
              {band.members.map((m, i) => {
                const role = m.instrument ?? m.primaryRole;
                return (
                  <li key={m.userId} className="animate-rise" style={{ animationDelay: `${i * 40}ms` }}>
                    <Link
                      href={`/members/${m.userId}`}
                      className="flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-surface-2"
                    >
                      <Avatar name={m.displayName} src={m.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 truncate font-medium">
                          {m.displayName}
                          {m.role === "leader" ? <Crown className="size-3.5 shrink-0 text-lime-text" aria-label="Leader" /> : null}
                        </span>
                        <span className="text-xs text-ink-3">
                          {BAND_ROLE_LABEL[m.role]}
                          {role ? ` · ${ROLE_LABELS[role]}` : ""}
                        </span>
                      </span>
                      {role ? <RoleIcon role={role} className="size-6 text-ink-3" animate={false} /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Booking history */}
          {insider ? (
            <Card>
              <CardHeader eyebrow="// session log" title="Booking history" />
              {history.length === 0 ? (
                <EmptyState title="No sessions yet" description="Book the music room for your first rehearsal." className="py-8" />
              ) : (
                <ul className="divide-y divide-line px-5 pb-2 pt-2">
                  {history.slice(0, 25).map((b) => {
                    const st = BOOKING_STATUS[b.status] ?? { label: b.status, tone: "neutral" as const };
                    return (
                      <li key={b.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <Link href={`/bookings/${b.id}`} className="block truncate text-sm font-medium hover:underline">
                            {b.title}
                          </Link>
                          <p className="text-xs text-ink-3">
                            {formatRange(new Date(b.startsAt), new Date(b.endsAt))}
                            {b.requestedByName ? ` · by ${b.requestedByName}` : ""}
                            {b.attended ? ` · ${b.attended} attended` : ""}
                          </p>
                        </div>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          ) : null}
        </div>

        <aside className="space-y-6">
          {/* Open positions */}
          <Card className="p-5">
            <p className="label-mono mb-3">// open positions</p>
            {band.openPositions.length === 0 ? (
              <p className="text-sm text-ink-3">Not recruiting right now.</p>
            ) : (
              <ul className="space-y-2">
                {band.openPositions.map((p) => (
                  <li key={p.role} className="flex items-start gap-3 rounded-2xl border border-coral/30 bg-coral/5 p-3">
                    <RoleIcon role={p.role} className="size-7 shrink-0 text-coral" />
                    <div className="text-sm">
                      <p className="font-semibold">{ROLE_LABELS[p.role]}</p>
                      {p.note ? <p className="text-ink-2">{p.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {v.canRequest && band.openPositions.length > 0 ? (
              <RequestJoinButton
                bandId={band.id}
                bandName={band.name}
                openRoles={band.openPositions.map((p) => p.role)}
                className="mt-4 w-full"
              />
            ) : null}
          </Card>

          {/* Upcoming */}
          <Card className="p-5">
            <p className="label-mono mb-3">// up next in the room</p>
            {band.upcomingSessions.length === 0 ? (
              <p className="text-sm text-ink-3">No sessions booked.</p>
            ) : (
              <ul className="space-y-2">
                {band.upcomingSessions.map((s) => (
                  <li key={s.id} className="rounded-2xl bg-surface-2 p-3">
                    <p className="text-sm font-medium">{s.title}</p>
                    <p className="text-xs text-ink-3">
                      {formatRange(new Date(s.startsAt), new Date(s.endsAt))}
                      {s.status === "pending" ? " · awaiting approval" : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* History */}
          {band.history.length > 0 ? (
            <Card className="p-5">
              <p className="label-mono mb-3 flex items-center gap-1.5">
                <History className="size-3.5" /> // membership history
              </p>
              <ol className="relative space-y-3 border-l border-line pl-4">
                {band.history.slice(0, 15).map((h) => (
                  <li key={h.id} className="relative text-sm">
                    <span className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-lime-text" />
                    <span className="font-medium">{h.displayName}</span> {HISTORY_LABEL[h.action] ?? h.action}
                    {h.note ? <span className="text-ink-3"> · {h.note}</span> : null}
                    <span className="block text-xs text-ink-3">{formatDay(new Date(h.createdAt))}</span>
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}

          <Card className="p-5 text-sm">
            <p className="label-mono mb-2">// pressing info</p>
            <p className="flex items-center gap-2 text-ink-2">
              <Users className="size-4" /> Formed {formatDay(new Date(band.createdAt))}
            </p>
            {band.leader ? (
              <p className="mt-1.5 flex items-center gap-2 text-ink-2">
                <Crown className="size-4" /> Led by {band.leader.displayName}
              </p>
            ) : null}
            {v.role && (v.canLeave || v.mustTransferToLeave) ? (
              <div className="mt-4 border-t border-line pt-4">
                {v.mustTransferToLeave ? (
                  <p className="text-xs text-ink-3">
                    You’re the only leader. Hand leadership to someone in <b>Band controls → Members</b> before leaving.
                  </p>
                ) : (
                  <LeaveBandButton bandId={band.id} bandName={band.name} />
                )}
              </div>
            ) : null}
          </Card>
        </aside>
      </div>
    </div>
  );
}
