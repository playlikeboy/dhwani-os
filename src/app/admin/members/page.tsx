import type { Metadata } from "next";
import Link from "next/link";
import { inArray } from "drizzle-orm";
import { UserCheck } from "lucide-react";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { FloatingNotes } from "@/components/music/art";
import { MemberTable } from "@/components/admin/member-table";
import { PendingMemberCard } from "@/components/admin/pending-member-card";
import { SearchBox } from "@/components/admin/search-box";
import { TabLinks } from "@/components/admin/tab-links";
import { MEMBER_FILTERS, type MemberFilter } from "@/lib/validation/moderation";
import { requireAdmin } from "@/server/session";
import { listMembersAdmin } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Members" };

const LABELS: Record<MemberFilter | "all", string> = {
  all: "Everyone",
  pending: "Pending",
  active: "Active",
  suspended: "Suspended",
  room_banned: "Room banned",
  rejected: "Rejected",
  removed: "Removed",
  admins: "Admins",
};
const PAGE = 50;

export default async function AdminMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const actor = await requireAdmin("members.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);

  // Default to the approval queue when people are waiting.
  const probe = await listMembersAdmin(db, actor, { limit: 1 });
  const counts = probe.counts as Record<string, number>;
  const requested = sp.status as MemberFilter | "all" | undefined;
  const status: MemberFilter | "all" =
    requested && (requested === "all" || (MEMBER_FILTERS as readonly string[]).includes(requested))
      ? requested
      : (counts.pending ?? 0) > 0
        ? "pending"
        : "active";

  const res = await listMembersAdmin(db, actor, {
    status: status === "all" ? undefined : status,
    q: sp.q || undefined,
    limit: PAGE,
    offset: (page - 1) * PAGE,
  });

  const extra =
    status === "pending" && res.items.length
      ? await db
          .select({
            userId: userProfiles.userId,
            secondaryRoles: userProfiles.secondaryRoles,
            instruments: userProfiles.instruments,
            genres: userProfiles.genres,
            bio: userProfiles.bio,
          })
          .from(userProfiles)
          .where(inArray(userProfiles.userId, res.items.map((i) => i.userId)))
      : [];
  const extraById = new Map(extra.map((e) => [e.userId, e]));

  const href = (s: string) => {
    const n = new URLSearchParams();
    n.set("status", s);
    if (sp.q) n.set("q", sp.q);
    return `/admin/members?${n.toString()}`;
  };
  const tabs = (["pending", "active", "suspended", "room_banned", "admins", "rejected", "removed", "all"] as const).map((k) => ({
    key: k,
    label: LABELS[k],
    href: href(k),
    count: k === "all" ? counts.all : counts[k],
    tone: k === "pending" ? ("coral" as const) : undefined,
  }));
  const pages = Math.max(1, Math.ceil(res.total / PAGE));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="// membership"
        title="Members"
        description="Approve new faces, manage access, and keep the roster healthy."
        actions={
          actor.permissions.has("roles.manage") ? (
            <Button asChild variant="outline">
              <Link href="/admin/roles">Roles & admins</Link>
            </Button>
          ) : null
        }
      />
      <TabLinks tabs={tabs} active={status} />
      <SearchBox placeholder="Search name, email or roll number…" />

      {res.items.length === 0 ? (
        <EmptyState
          className="card"
          art={status === "pending" ? <UserCheck className="size-12" /> : <FloatingNotes className="w-40" />}
          title={status === "pending" ? "Approval queue is clear" : "Nobody here"}
          description={status === "pending" ? "New applications will appear here the moment someone signs up." : "Try another tab or search."}
        />
      ) : status === "pending" ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {res.items.map((m) => {
            const e = extraById.get(m.userId);
            return (
              <PendingMemberCard
                key={m.userId}
                m={{
                  userId: m.userId,
                  name: m.displayName ?? m.name,
                  email: m.email,
                  image: m.image,
                  rollNo: m.rollNo,
                  department: m.department,
                  entryYear: m.entryYear,
                  academicYear: m.academicYear,
                  primaryRole: m.primaryRole,
                  secondaryRoles: e?.secondaryRoles ?? [],
                  instruments: e?.instruments ?? [],
                  genres: e?.genres ?? [],
                  bio: e?.bio ?? null,
                  appliedAt: m.appliedAt,
                }}
              />
            );
          })}
        </div>
      ) : (
        <MemberTable rows={res.items} />
      )}

      {pages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label="Pagination">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${href(status)}&page=${page - 1}`}>Previous</Link>
            </Button>
          ) : null}
          <span className="label-mono px-2">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`${href(status)}&page=${page + 1}`}>Next</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
