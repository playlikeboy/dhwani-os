import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CalendarClock, Check, Guitar, ShieldAlert, UserPlus, Wrench } from "lucide-react";
import { db } from "@/db";
import { Equalizer } from "@/components/music/art";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, Card, CardHeader, EmptyState, PageHeader, Stat, TextLink } from "@/components/ui/primitives";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { formatDateTime, formatTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getAdminDashboard } from "@/server/services/analytics";
import { finalizePastBookings } from "@/server/services/bookings";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Overview" };

export default async function AdminOverview() {
  const actor = await requireAdmin();
  // Keep booking states honest whenever an admin looks (cron does this too).
  await finalizePastBookings(db).catch((e) => console.error("[admin] finalize failed", e));
  const d = await getAdminDashboard(db, actor);
  const room = d.room;
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="// admin console" title="Club at a glance" description="Approvals, the room, and everything that needs a human." />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pending members" value={d.pendingMembers.count} icon={<UserPlus />} accent={d.pendingMembers.count > 0} />
        <Stat label="Pending bands" value={d.pendingBands.count} icon={<Guitar />} />
        <Stat label="Pending bookings" value={d.pendingBookings.count} icon={<CalendarClock />} />
        <Stat label="Room utilisation" value={`${Math.round(d.roomUtilization * 100)}%`} hint="this month" />
      </section>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <CardHeader
            eyebrow="// approvals"
            title="New members waiting"
            action={<TextLink href="/admin/members?status=pending">Review all</TextLink>}
          />
          {d.pendingMembers.items.length === 0 ? (
            <EmptyState title="All caught up" description="No membership applications waiting." className="py-8" />
          ) : (
            <ul className="space-y-1 p-2 pt-3">
              {d.pendingMembers.items.map((m) => (
                <li key={m.userId}>
                  <Link href={`/admin/members/${m.userId}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                    <Avatar name={m.displayName} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{m.displayName}</span>
                      <span className="block truncate text-xs text-ink-3">
                        {ROLE_LABELS[m.primaryRole as MusicalRole]} · {m.email} · {relativeTime(m.appliedAt)}
                      </span>
                    </span>
                    <Badge tone="amber" dot>
                      pending
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader eyebrow="// approvals" title="Bands & bookings to decide" />
          <ul className="space-y-1 p-2 pt-3">
            {d.pendingBands.items.map((b) => (
              <li key={b.bandId}>
                <Link href={`/admin/bands/${b.bandId}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                  <Guitar className="ml-1 size-5 text-lime-text" />
                  <span className="flex-1 truncate">
                    New band <b>{b.name}</b>
                    <span className="block text-xs text-ink-3">{relativeTime(b.createdAt)}</span>
                  </span>
                  <ArrowRight className="size-4 text-ink-3" />
                </Link>
              </li>
            ))}
            {d.pendingBookings.items.map((b) => (
              <li key={b.bookingId}>
                <Link href={`/bookings/${b.bookingId}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                  <CalendarClock className="ml-1 size-5 text-amber" />
                  <span className="flex-1 truncate">
                    <b>{b.title}</b> by {b.who}
                    <span className="block text-xs text-ink-3">{formatDateTime(b.startsAt)}</span>
                  </span>
                  <ArrowRight className="size-4 text-ink-3" />
                </Link>
              </li>
            ))}
            {d.pendingBands.items.length + d.pendingBookings.items.length === 0 ? (
              <li className="flex items-center gap-2 px-4 py-6 text-sm text-ink-3">
                <Check className="size-4 text-lime-text" /> Nothing to decide.
              </li>
            ) : null}
          </ul>
        </Card>

        <Card className={cn(room?.state === "in_use" && "border-coral/40")}>
          <CardHeader eyebrow="// live" title="The room right now" action={<TextLink href="/calendar">Calendar</TextLink>} />
          <div className="p-5 pt-3">
            {!room ? (
              <p className="text-sm text-ink-3">No active room configured.</p>
            ) : (
              <div className="flex items-center gap-4">
                <span
                  className={cn(
                    "flex size-14 items-center justify-center rounded-2xl",
                    room.state === "in_use" ? "bg-coral/15 text-coral" : room.state === "free" ? "bg-lime/20 text-lime-text" : "bg-surface-2 text-ink-3",
                  )}
                >
                  <Equalizer bars={5} playing={room.state === "in_use"} className="h-6" />
                </span>
                <div className="min-w-0 text-sm">
                  <p className="font-display text-xl font-semibold capitalize">{room.state.replace("_", " ")}</p>
                  {room.current ? (
                    <p className="text-ink-2">
                      {room.current.title}
                      {room.current.who ? ` · ${room.current.who}` : ""} until {formatTime(room.current.endsAt)}
                    </p>
                  ) : room.freeUntil ? (
                    <p className="text-ink-2">Free until {formatTime(room.freeUntil)}</p>
                  ) : null}
                  {room.next ? (
                    <p className="text-xs text-ink-3">
                      Next: {room.next.title} · {formatDateTime(room.next.startsAt)}
                    </p>
                  ) : null}
                </div>
              </div>
            )}
          </div>
          {d.upcomingReservations.length > 0 ? (
            <ul className="divide-y divide-line border-t border-line">
              {d.upcomingReservations.map((r) => (
                <li key={r.bookingId}>
                  <Link href={`/bookings/${r.bookingId}`} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-surface-2">
                    <span className="w-28 shrink-0 text-xs text-ink-3">{formatDateTime(r.startsAt)}</span>
                    <span className="min-w-0 flex-1 truncate">
                      {r.title} <span className="text-ink-3">· {r.who}</span>
                    </span>
                    <Badge tone={r.status === "pending" ? "amber" : "lime"}>{r.status}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>

        <Card className={cn(d.issues.total > 0 && "border-amber/40")}>
          <CardHeader eyebrow="// needs attention" title={d.issues.total ? `${d.issues.total} unresolved issue${d.issues.total === 1 ? "" : "s"}` : "No open issues"} />
          <ul className="space-y-1 p-2 pt-3 text-sm">
            {d.issues.unresolvedBookings.map((b) => (
              <li key={b.bookingId}>
                <Link href={`/bookings/${b.bookingId}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                  <AlertTriangle className="size-4 text-amber" />
                  <span className="flex-1 truncate">
                    Attendance not recorded: <b>{b.title}</b> ({b.who})
                  </span>
                </Link>
              </li>
            ))}
            {d.issues.equipmentNeedingRepair.map((e) => (
              <li key={e.id}>
                <Link href="/admin/equipment" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                  <Wrench className="size-4 text-coral" />
                  <span className="flex-1 truncate">
                    {e.name} — {e.condition.replace("_", " ")}
                  </span>
                </Link>
              </li>
            ))}
            {d.issues.pendingEquipmentRequests > 0 ? (
              <li>
                <Link href="/admin/equipment" className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-surface-2">
                  <Wrench className="size-4 text-amber" />
                  {d.issues.pendingEquipmentRequests} gear request(s) waiting
                </Link>
              </li>
            ) : null}
            {d.issues.total === 0 ? <li className="px-4 py-6 text-ink-3">Everything is in tune.</li> : null}
          </ul>
        </Card>

        <Card>
          <CardHeader eyebrow="// this month" title="Most active" action={<TextLink href="/admin/analytics">Analytics</TextLink>} />
          <div className="grid gap-4 p-5 pt-4 sm:grid-cols-2">
            <ol className="space-y-2">
              {d.mostActiveMembers.slice(0, 5).map((m, i) => (
                <li key={m.userId} className="flex items-center gap-2.5 text-sm">
                  <span className="w-4 font-mono text-xs text-ink-3">{i + 1}</span>
                  <Avatar name={m.displayName} src={m.avatarUrl} size="sm" />
                  <span className="min-w-0 flex-1 truncate">{m.displayName}</span>
                  <span className="text-xs tabular-nums text-ink-3">{m.practiceHours}h</span>
                </li>
              ))}
              {d.mostActiveMembers.length === 0 ? <li className="text-sm text-ink-3">No verified activity yet.</li> : null}
            </ol>
            <ol className="space-y-2">
              {d.mostActiveBands.slice(0, 5).map((b, i) => (
                <li key={b.bandId} className="flex items-center gap-2.5 text-sm">
                  <span className="w-4 font-mono text-xs text-ink-3">{i + 1}</span>
                  <span className="size-6 rounded-md" style={{ background: b.accentColor ?? "var(--lime)" }} />
                  <span className="min-w-0 flex-1 truncate">{b.name}</span>
                  <span className="text-xs tabular-nums text-ink-3">{b.attendedSessions} sess.</span>
                </li>
              ))}
              {d.mostActiveBands.length === 0 ? <li className="text-sm text-ink-3">No band rehearsals yet.</li> : null}
            </ol>
          </div>
        </Card>

        <Card>
          <CardHeader eyebrow="// moderation" title="Recent actions" action={<TextLink href="/admin/moderation">All</TextLink>} />
          <ul className="space-y-1 p-2 pt-3 text-sm">
            {d.recentModeration.map((m) => (
              <li key={m.id} className="flex items-start gap-3 rounded-2xl px-3 py-2.5">
                <ShieldAlert className={cn("mt-0.5 size-4", m.reversed ? "text-ink-3" : "text-coral")} />
                <span className="min-w-0 flex-1">
                  <b>{m.type.replace("_", " ")}</b> · {m.member}
                  <span className="block truncate text-xs text-ink-3">
                    {m.reason} — by {m.by}, {relativeTime(m.createdAt)}
                    {m.reversed ? " (reversed)" : ""}
                  </span>
                </span>
              </li>
            ))}
            {d.recentModeration.length === 0 ? <li className="px-4 py-6 text-ink-3">No moderation actions.</li> : null}
          </ul>
          <div className="border-t border-line p-4">
            <p className="label-mono mb-2">Recent club activity</p>
            <ul className="space-y-1.5 text-xs text-ink-2">
              {d.recentActivity.slice(0, 6).map((a) => (
                <li key={a.id} className="flex gap-2">
                  <span className="w-16 shrink-0 text-ink-3">{relativeTime(a.createdAt)}</span>
                  <span className="truncate">
                    {a.actor ?? "System"} · <span className="font-mono">{a.action}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href="/admin/rooms">Room schedule</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/admin/settings">Club settings</Link>
        </Button>
      </div>
    </div>
  );
}
