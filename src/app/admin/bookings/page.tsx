import type { Metadata } from "next";
import Link from "next/link";
import { Filter, Inbox } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { Avatar, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/bookings/booking-card";
import { AdminRowActions, CreateOnBehalf } from "@/components/bookings/admin-booking-actions";
import { loadBookingFormContext } from "@/components/bookings/server-context";
import { listBookingsAdmin } from "@/server/services/bookings";
import { requireAdmin } from "@/server/session";
import { BOOKING_STATUSES, BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/validation/booking";
import { addDays, formatDay, formatDuration, formatTime, fromLocal, relativeTime } from "@/lib/time";

export const metadata: Metadata = { title: "Bookings" };

const PAGE = 30;
const isDate = (s?: string) => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));

type Row = Awaited<ReturnType<typeof listBookingsAdmin>>["rows"][number];

function BookingRow({ r, now }: { r: Row; now: Date }) {
  const minutes = Math.round((r.endsAt.getTime() - r.startsAt.getTime()) / 60000);
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
      <Link href={`/bookings/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar name={r.requesterName} src={r.requesterImage} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{r.title}</p>
          <p className="truncate text-xs text-ink-3">
            {r.requesterName}
            {r.bandName ? ` · ${r.bandName}` : ""} · {r.participantCount} {r.participantCount === 1 ? "person" : "people"}
            {r.status === "completed" || r.status === "no_show" ? ` · ${r.attendedCount} attended` : ""}
          </p>
        </div>
      </Link>
      <div className="flex items-center gap-3 sm:w-[22rem] sm:justify-end">
        <div className="min-w-0 flex-1 text-sm sm:flex-none sm:text-right">
          <p className="font-medium tabular-nums">
            {formatDay(r.startsAt)} · {formatTime(r.startsAt)}
          </p>
          <p className="text-xs text-ink-3">
            {formatDuration(minutes)} · {r.startsAt > now ? relativeTime(r.startsAt, now) : `booked ${relativeTime(r.createdAt, now)}`}
          </p>
        </div>
        <StatusBadge status={r.status} />
        <AdminRowActions id={r.id} status={r.status} ended={r.endsAt <= now} />
      </div>
    </li>
  );
}

export default async function AdminBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; from?: string; to?: string; q?: string; page?: string }>;
}) {
  const actor = await requireAdmin("bookings.manage");
  const sp = await searchParams;
  const status = BOOKING_STATUSES.includes(sp.status as BookingStatus) ? (sp.status as BookingStatus) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const [pending, list, ctx] = await Promise.all([
    listBookingsAdmin(db, actor, { status: "pending", limit: 20 }),
    listBookingsAdmin(db, actor, {
      status,
      from: isDate(sp.from) ? fromLocal(sp.from!, 0) : undefined,
      to: isDate(sp.to) ? fromLocal(addDays(sp.to!, 1), 0) : undefined,
      q: sp.q?.slice(0, 80) || undefined,
      limit: PAGE,
      offset: (page - 1) * PAGE,
    }),
    loadBookingFormContext(actor),
  ]);
  const now = new Date();
  const qs = (p: number) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ status: sp.status, from: sp.from, to: sp.to, q: sp.q })) if (v) u.set(k, v);
    u.set("page", String(p));
    return `?${u.toString()}`;
  };
  const pages = Math.max(1, Math.ceil(list.total / PAGE));
  return (
    <>
      <PageHeader
        eyebrow="// admin · room bookings"
        title="Bookings"
        description="Approve requests, step in on conflicts, book for members and record attendance."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/calendar">Open calendar</Link>
            </Button>
            <CreateOnBehalf ctx={ctx} adminName={actor.displayName} />
          </>
        }
      />

      <section className="mb-8">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
          <Inbox className="size-5 text-amber" /> Waiting for approval
          {pending.total > 0 ? <span className="rounded-full bg-amber/15 px-2 text-sm text-amber">{pending.total}</span> : null}
        </h2>
        {pending.rows.length === 0 ? (
          <Card className="px-5 py-4 text-sm text-ink-3">No pending requests. 🎧 All quiet.</Card>
        ) : (
          <Card className="overflow-hidden border-amber/40">
            <ul className="divide-y divide-line">
              {pending.rows.map((r) => (
                <BookingRow key={r.id} r={r} now={now} />
              ))}
            </ul>
          </Card>
        )}
      </section>

      <section>
        <form className="card mb-4 grid gap-2 p-3 sm:grid-cols-[1.4fr_1fr_1fr_1fr_auto]" method="get">
          <input
            name="q"
            defaultValue={sp.q}
            placeholder="Search title, member, band, email"
            className="h-10 rounded-xl border border-line-strong/70 bg-surface px-3 text-sm focus:border-lime-text focus:outline-none"
            aria-label="Search"
          />
          <select
            name="status"
            defaultValue={status ?? ""}
            className="h-10 rounded-xl border border-line-strong/70 bg-surface px-3 text-sm"
            aria-label="Status"
          >
            <option value="">All statuses</option>
            {BOOKING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {BOOKING_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          <input type="date" name="from" defaultValue={sp.from} aria-label="From" className="h-10 rounded-xl border border-line-strong/70 bg-surface px-3 text-sm" />
          <input type="date" name="to" defaultValue={sp.to} aria-label="To" className="h-10 rounded-xl border border-line-strong/70 bg-surface px-3 text-sm" />
          <Button type="submit" variant="ink">
            <Filter /> Filter
          </Button>
        </form>
        <p className="mb-2 text-sm text-ink-3">
          {list.total} booking{list.total === 1 ? "" : "s"}
        </p>
        {list.rows.length === 0 ? (
          <EmptyState className="card" title="No bookings match" description="Try a wider date range or clear the filters." />
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-line">
              {list.rows.map((r) => (
                <BookingRow key={r.id} r={r} now={now} />
              ))}
            </ul>
          </Card>
        )}
        {pages > 1 ? (
          <div className="mt-4 flex items-center justify-between text-sm">
            <Button asChild variant="outline" size="sm" className={page <= 1 ? "pointer-events-none opacity-40" : ""}>
              <Link href={qs(page - 1)}>Previous</Link>
            </Button>
            <span className="text-ink-3">
              Page {page} of {pages}
            </span>
            <Button asChild variant="outline" size="sm" className={page >= pages ? "pointer-events-none opacity-40" : ""}>
              <Link href={qs(page + 1)}>Next</Link>
            </Button>
          </div>
        ) : null}
      </section>
    </>
  );
}
