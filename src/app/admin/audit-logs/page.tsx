import type { Metadata } from "next";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { AuditEntry } from "@/components/admin/audit-entry";
import { AuditTypeFilter } from "@/components/admin/audit-filters";
import { SearchBox } from "@/components/admin/search-box";
import { requireAdmin } from "@/server/session";
import { listAuditLogs } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 50;

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; actor?: string; entity?: string; page?: string }>;
}) {
  const actor = await requireAdmin("audit.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const res = await listAuditLogs(db, actor, {
    q: sp.q || undefined,
    entityType: sp.type || undefined,
    actorId: sp.actor || undefined,
    entityId: sp.entity || undefined,
    limit: PAGE,
    offset: (page - 1) * PAGE,
  });
  const pages = Math.max(1, Math.ceil(res.total / PAGE));
  const link = (p: number) => {
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "page") n.set(k, v);
    n.set("page", String(p));
    return `?${n.toString()}`;
  };
  return (
    <div className="space-y-5">
      <PageHeader eyebrow="// append-only" title="Audit log" description={`${res.total} recorded actions. Entries can’t be edited or deleted.`} />
      <div className="grid gap-2 sm:grid-cols-[1fr_14rem]">
        <SearchBox placeholder="Search action, actor or id…" />
        <AuditTypeFilter types={res.entityTypes} />
      </div>
      {sp.actor || sp.entity ? (
        <p className="text-sm text-ink-3">
          Filtered by {sp.actor ? "actor" : "entity"}.{" "}
          <Link href="/admin/audit-logs" className="underline">
            Clear
          </Link>
        </p>
      ) : null}
      <Card className="p-2">
        {res.items.length === 0 ? (
          <EmptyState art={<ScrollText className="size-10" />} title="No entries" description="Nothing matches these filters." />
        ) : (
          res.items.map((i) => <AuditEntry key={i.id} item={i} />)
        )}
      </Card>
      {pages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label="Pagination">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={link(page - 1)}>Newer</Link>
            </Button>
          ) : null}
          <span className="label-mono px-2">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={link(page + 1)}>Older</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
