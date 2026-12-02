import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { db } from "@/db";
import { Badge, Card, CardHeader, Stat } from "@/components/ui/primitives";
import { BandCover } from "@/components/bands/band-cover";
import { BandMembersAdmin, BandStatusActions } from "@/components/admin/band-admin";
import { StateBadge } from "@/components/admin/state-badge";
import { formatDay, formatRange, relativeTime } from "@/lib/time";
import { AppError } from "@/server/errors";
import { requireAdmin } from "@/server/session";
import { getBandAdmin, getBandBookingHistory } from "@/server/services/bands";

export const metadata: Metadata = { title: "Band" };

export default async function AdminBandPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin("bands.manage");
  const { id } = await params;
  let band;
  let history;
  try {
    [band, history] = await Promise.all([getBandAdmin(db, actor, id), getBandBookingHistory(db, actor, id)]);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) notFound();
    throw err;
  }
  const live = band.status !== "archived" && band.status !== "rejected";
  return (
    <div className="space-y-6">
      <Link href="/admin/bands" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> All bands
      </Link>
      <section className="card overflow-hidden">
        <BandCover name={band.name} accentColor={band.accentColor} logoUrl={band.logoUrl} className="h-36 sm:h-44" showName={false} />
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-3xl font-semibold">{band.name}</h1>
              <StateBadge state={band.status} />
            </div>
            <p className="mt-1 text-sm text-ink-2">
              {[band.primaryGenre, ...band.secondaryGenres].join(" · ")} · created {formatDay(new Date(band.createdAt))}
            </p>
            {band.decisionReason ? <p className="mt-2 text-sm text-ink-3">Note: {band.decisionReason}</p> : null}
            {band.status === "approved" ? (
              <Link href={`/bands/${band.slug}`} className="mt-2 inline-flex items-center gap-1 text-xs text-ink-3 underline">
                Public page <ExternalLink className="size-3" />
              </Link>
            ) : null}
          </div>
          <BandStatusActions bandId={band.id} name={band.name} status={band.status} />
        </div>
        <p className="border-t border-line px-5 py-4 text-sm text-ink-2 sm:px-6">{band.description}</p>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Members" value={band.stats.memberCount} />
        <Stat label="Attended sessions" value={band.stats.sessions} hint={`${band.stats.hours}h played`} accent />
        <Stat label="Bookings made" value={band.stats.bookings} hint="reservations, not attendance" />
        <Stat label="Last 30 days" value={band.stats.sessionsLast30Days} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader eyebrow="// roster" title="Members" />
          <div className="p-4">
            <BandMembersAdmin bandId={band.id} members={band.members} editable={live} />
          </div>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader eyebrow="// room" title="Booking history" />
            <ul className="space-y-1 p-4">
              {history.length === 0 ? (
                <li className="text-sm text-ink-3">No bookings yet.</li>
              ) : (
                history.slice(0, 12).map((b) => (
                  <li key={b.id}>
                    <Link href={`/bookings/${b.id}`} className="flex items-center justify-between gap-3 rounded-xl p-2 hover:bg-surface-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{b.title}</span>
                        <span className="text-xs text-ink-3">{formatRange(new Date(b.startsAt), new Date(b.endsAt))}</span>
                      </span>
                      <Badge>{String(b.status).replace("_", "-")}</Badge>
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </Card>
          <Card>
            <CardHeader eyebrow="// timeline" title="Membership history" />
            <ul className="space-y-1.5 p-4 text-sm">
              {band.history.length === 0 ? (
                <li className="text-ink-3">Nothing yet.</li>
              ) : (
                band.history.slice(0, 20).map((h) => (
                  <li key={h.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="font-medium">{h.displayName}</span>{" "}
                      <span className="text-ink-2">{h.action.replaceAll("_", " ")}</span>
                      {h.actorName && h.actorName !== h.displayName ? <span className="text-ink-3"> · by {h.actorName}</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-ink-3">{relativeTime(new Date(h.createdAt))}</span>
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
