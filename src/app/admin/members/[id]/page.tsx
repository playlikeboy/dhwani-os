import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MailCheck } from "lucide-react";
import { db } from "@/db";
import { Avatar, BatchBadge, Badge, Card, CardHeader, Stat } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import { ClubBadgePill } from "@/components/badges/club-badge";
import { StateBadge } from "@/components/admin/state-badge";
import { MemberActions } from "@/components/admin/member-actions";
import { AuditEntry } from "@/components/admin/audit-entry";
import { ACADEMIC_YEARS, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { ROLE_LABEL } from "@/lib/permissions";
import { formatDay, formatDayLong, formatRange } from "@/lib/time";
import { batchBadge } from "@/lib/utils";
import { AppError } from "@/server/errors";
import { requireAdmin } from "@/server/session";
import { listBadges } from "@/server/services/badges";
import { getMemberAdmin } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Member" };

const MOD_LABEL = { suspension: "Suspension", room_ban: "Room access revoked", removal: "Removed", warning: "Warning" } as const;

export default async function AdminMemberPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin("members.view");
  const { id } = await params;
  let m;
  let allBadges;
  try {
    [m, allBadges] = await Promise.all([getMemberAdmin(db, actor, id), listBadges(db)]);
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    throw err;
  }
  const pr = m.profile;
  const name = pr?.displayName ?? m.name;
  const year = ACADEMIC_YEARS.find((y) => y.value === pr?.academicYear)?.label;

  return (
    <div className="space-y-6">
      <Link href="/admin/members" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> All members
      </Link>

      <section className="card flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:p-6">
        <Avatar name={name} src={m.image} size="xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold">{name}</h1>
            <BatchBadge value={batchBadge(pr?.entryYear)} className="px-2 py-0.5 text-xs" />
            <StateBadge state={m.state} />
            {m.roomBan ? <Badge tone="coral">Room access revoked</Badge> : null}
            {m.role !== "member" ? <Badge tone="sage">{ROLE_LABEL[m.role]}</Badge> : null}
            {m.badges.map((b) => (
              <ClubBadgePill key={b.id} name={b.name} icon={b.icon} tone={b.tone} note={b.note} />
            ))}
          </div>
          {pr && pr.fullName !== name ? <p className="text-sm text-ink-2">{pr.fullName}</p> : null}
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              {m.emailVerified ? <MailCheck className="size-4 text-lime-text" /> : <Mail className="size-4" />}
              {m.email}
            </span>
            {pr?.collegeEmail ? <span>{pr.collegeEmail}</span> : null}
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-surface-2 p-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="label-mono !text-[10px]">Roll no</dt>
              <dd className="font-mono font-semibold">{pr?.rollNo ?? "—"}</dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Branch</dt>
              <dd>{pr?.department ?? "—"}</dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Entry · year</dt>
              <dd>
                {pr?.entryYear ?? "—"} · {year ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Registered</dt>
              <dd>{formatDay(m.registeredAt)}</dd>
            </div>
          </dl>
          {pr ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="solid" className="gap-1.5">
                <RoleIcon role={pr.primaryRole} className="size-3.5" />
                {ROLE_LABELS[pr.primaryRole as MusicalRole]}
              </Badge>
              {pr.genres.map((g) => (
                <Badge key={g} tone="outline">
                  {g}
                </Badge>
              ))}
              {m.state === "active" ? (
                <Link href={`/members/${m.userId}`} className="text-xs text-ink-3 underline underline-offset-2">
                  Public profile
                </Link>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-ink-3">Hasn’t finished onboarding.</p>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Bookings" value={m.stats.bookingsTotal} />
        <Stat label="Attended" value={m.stats.attended} />
        <Stat label="No-shows" value={m.stats.noShows} />
        <Stat label="Practice" value={`${Math.round(m.stats.practiceMinutes / 6) / 10}h`} />
        <Stat label="30-day activity" value={m.stats.activity30d} className="col-span-2 md:col-span-1" />
      </div>

      <MemberActions
        userId={m.userId}
        name={name}
        state={m.state}
        role={m.role}
        suspension={m.suspension}
        roomBan={m.roomBan}
        canActOn={m.viewerCanActOn}
        viewer={{ role: actor.role, permissions: [...actor.permissions] }}
        overrides={m.permissionOverrides.map((o) => ({ permission: o.permission, granted: o.granted }))}
        effective={m.effectivePermissions}
        badges={m.badges}
        allBadges={allBadges}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader eyebrow="History" title="Moderation" />
          <ul className="space-y-2 p-4">
            {m.moderation.length === 0 ? (
              <li className="text-sm text-ink-3">Clean record.</li>
            ) : (
              m.moderation.map((x) => (
                <li key={x.id} className="rounded-2xl border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={x.type === "warning" ? "amber" : x.type === "room_ban" ? "coral" : "danger"}>{MOD_LABEL[x.type]}</Badge>
                    {x.reversedAt ? <Badge tone="outline">Reversed</Badge> : null}
                    <span className="text-xs text-ink-3">
                      by {x.createdByName} · {formatDay(x.createdAt)}
                      {x.endsAt ? ` → ${formatDayLong(x.endsAt)}` : x.type === "warning" ? "" : " · indefinite"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-ink-2">{x.reason}</p>
                  {x.reversedAt ? (
                    <p className="mt-1 text-xs text-ink-3">
                      Reversed by {x.reversedByName} {x.reversalReason ? `— ${x.reversalReason}` : ""}
                    </p>
                  ) : null}
                </li>
              ))
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader eyebrow="Bands" title="Band memberships" />
          <ul className="space-y-1 p-4">
            {m.bands.length === 0 ? (
              <li className="text-sm text-ink-3">No bands.</li>
            ) : (
              m.bands.map((b) => (
                <li key={`${b.bandId}-${b.joinedAt.toISOString()}`}>
                  <Link href={`/admin/bands/${b.bandId}`} className="flex items-center justify-between gap-3 rounded-xl p-2 hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{b.name}</span>
                      <span className="text-xs capitalize text-ink-3">
                        {b.role.replace("_", "-")} · {formatDay(b.joinedAt)}
                        {b.leftAt ? ` → left ${formatDay(b.leftAt)}` : ""}
                      </span>
                    </span>
                    <StateBadge state={b.leftAt ? "removed" : b.status} />
                  </Link>
                </li>
              ))
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader eyebrow="Room" title="Recent bookings" />
          <ul className="space-y-1 p-4">
            {m.recentBookings.length === 0 ? (
              <li className="text-sm text-ink-3">No bookings.</li>
            ) : (
              m.recentBookings.map((b) => (
                <li key={b.id}>
                  <Link href={`/bookings/${b.id}`} className="flex items-center justify-between gap-3 rounded-xl p-2 hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{b.title}</span>
                      <span className="text-xs text-ink-3">{formatRange(b.startsAt, b.endsAt)}</span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                      {b.attended ? <Badge tone="lime">Attended</Badge> : null}
                      <Badge tone={b.status === "no_show" ? "danger" : b.status === "cancelled" ? "outline" : "neutral"}>
                        {b.status.replace("_", "-")}
                      </Badge>
                    </span>
                  </Link>
                </li>
              ))
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader eyebrow="Audit" title="Audit trail" />
          <div className="p-2">
            {m.audit.length === 0 ? <p className="p-3 text-sm text-ink-3">Nothing logged.</p> : m.audit.map((a) => <AuditEntry key={a.id} item={a} />)}
          </div>
        </Card>
      </div>
    </div>
  );
}
