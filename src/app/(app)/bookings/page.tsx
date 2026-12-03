import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Plus } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { Cassette, Vinyl } from "@/components/music/art";
import { BookingCard } from "@/components/bookings/booking-card";
import { listMyBookings, type MyBookingsScope } from "@/server/services/bookings";
import { requireMember } from "@/server/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "My bookings" };

const TABS: Array<{ value: MyBookingsScope; label: string }> = [
  { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past" },
  { value: "cancelled", label: "Cancelled" },
];

export default async function MyBookingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireMember();
  const { tab } = await searchParams;
  const scope: MyBookingsScope = TABS.some((t) => t.value === tab) ? (tab as MyBookingsScope) : "upcoming";
  const rows = await listMyBookings(db, actor.userId, { scope, limit: 200 });
  const now = new Date();
  return (
    <>
      <PageHeader
        eyebrow="Your sessions"
        title="My bookings"
        description="Every session you’ve booked or been added to — solo and with your bands."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/calendar">
                <CalendarDays /> Calendar
              </Link>
            </Button>
            <Button asChild data-sound="strum">
              <Link href="/bookings/new">
                <Plus /> New booking
              </Link>
            </Button>
          </>
        }
      />
      <nav className="mb-5 inline-flex rounded-full bg-surface-2 p-1" aria-label="Booking filters">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={`/bookings?tab=${t.value}`}
            role="tab"
            aria-selected={scope === t.value}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm font-medium transition-all",
              scope === t.value ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState
          className="card"
          art={scope === "upcoming" ? <Vinyl className="w-32" /> : <Cassette className="w-44" />}
          title={scope === "upcoming" ? "No sessions lined up" : scope === "past" ? "No past sessions yet" : "Nothing cancelled"}
          description={
            scope === "upcoming"
              ? "The room’s waiting. Book an hour, bring a friend, make some noise."
              : scope === "past"
                ? "Once you’ve played a session it shows up here — with your attendance."
                : "Cancelled and declined bookings will be listed here."
          }
          action={
            scope !== "cancelled" ? (
              <Button asChild data-sound="strum">
                <Link href="/bookings/new">
                  <Plus /> Book the room
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {rows.map((b, i) => (
            <li key={b.id} className="animate-rise" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
              <BookingCard b={b} now={now} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
