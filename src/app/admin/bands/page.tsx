import type { Metadata } from "next";
import Link from "next/link";
import { Guitar } from "lucide-react";
import { db } from "@/db";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { BandMark } from "@/components/bands/band-cover";
import { PendingBandCard } from "@/components/admin/band-admin";
import { SearchBox } from "@/components/admin/search-box";
import { StateBadge } from "@/components/admin/state-badge";
import { TabLinks } from "@/components/admin/tab-links";
import { formatDay } from "@/lib/time";
import { requireAdmin } from "@/server/session";
import { listBandsAdmin } from "@/server/services/bands";

export const metadata: Metadata = { title: "Bands" };

const STATUSES = ["pending", "approved", "suspended", "archived", "rejected"] as const;
type S = (typeof STATUSES)[number];

export default async function AdminBandsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const actor = await requireAdmin("bands.manage");
  const sp = await searchParams;
  const all = await listBandsAdmin(db, actor, { q: sp.q || undefined });
  const counts = Object.fromEntries(STATUSES.map((s) => [s, all.filter((b) => b.status === s).length])) as Record<S, number>;
  const status: S | "all" =
    sp.status && (sp.status === "all" || (STATUSES as readonly string[]).includes(sp.status))
      ? (sp.status as S | "all")
      : counts.pending > 0
        ? "pending"
        : "approved";
  const rows = status === "all" ? all : all.filter((b) => b.status === status);
  const href = (s: string) => `/admin/bands?status=${s}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`;

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="// the lineup" title="Bands" description="Approve new bands and keep the official roster in tune." />
      <TabLinks
        active={status}
        tabs={[
          ...STATUSES.map((s) => ({
            key: s,
            label: s[0]!.toUpperCase() + s.slice(1),
            href: href(s),
            count: counts[s],
            tone: s === "pending" ? ("coral" as const) : undefined,
          })),
          { key: "all", label: "All", href: href("all"), count: all.length },
        ]}
      />
      <SearchBox placeholder="Search bands…" />

      {rows.length === 0 ? (
        <EmptyState
          className="card"
          art={<Guitar className="size-10" />}
          title={status === "pending" ? "No bands waiting" : "No bands here"}
          description={status === "pending" ? "New band requests show up here for approval." : undefined}
        />
      ) : status === "pending" ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((b) => (
            <PendingBandCard key={b.id} band={b} />
          ))}
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((b) => (
            <li key={b.id}>
              <Link href={`/admin/bands/${b.id}`} className="card flex items-center gap-4 p-4 transition-transform hover:-translate-y-0.5">
                <BandMark name={b.name} accentColor={b.accentColor} logoUrl={b.logoUrl} size={52} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold">{b.name}</p>
                    <StateBadge state={b.status} />
                  </div>
                  <p className="truncate text-xs text-ink-3">
                    {b.primaryGenre} · {b.memberCount} members · led by {b.leaders.map((l) => l.displayName).join(", ") || "—"}
                  </p>
                  <p className="mt-1 text-xs text-ink-3">
                    <span className="text-ink">{b.attendedSessions}</span> attended · {b.bookingCount} booked ·{" "}
                    {b.pendingRequests} requests · since {formatDay(new Date(b.createdAt))}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
