import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { KeyStatusCard } from "@/components/keys/key-status-card";
import { KeyTimeline } from "@/components/keys/key-timeline";
import { AddKeySetButton, DisputeList, ExportKeyHistoryButton, KeyAdminTools } from "@/components/keys/key-admin";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui/primitives";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { getKeyStatus, keyAdminQueues, listKeys, listMovements } from "@/server/services/keys";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Keys" };

export default async function AdminKeysPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const actor = await requireAdmin("keys.manage");
  const { key } = await searchParams;
  const [keys, queues] = await Promise.all([listKeys(db), keyAdminQueues(db)]);
  const status = key ? await getKeyStatus(db, key) : (keys[0] ?? null);
  const history = status ? await listMovements(db, status.id, { limit: 30 }) : null;
  const openDisputes = queues.disputes.filter((d) => d.status === "open").length;
  return (
    <div className="space-y-6 md:space-y-8">
      <PageHeader
        eyebrow="Admin"
        title="Key management"
        description="Correct records, handle disputes and track every handover. History is permanent — corrections are added, never edited."
        actions={
          <>
            <ExportKeyHistoryButton />
            <AddKeySetButton />
          </>
        }
      />
      {keys.length > 1 ? (
        <nav className="flex gap-2 overflow-x-auto scrollbar-none" aria-label="Key sets">
          {keys.map((k) => (
            <Link
              key={k.id}
              href={`/admin/keys?key=${k.slug}`}
              className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium", k.id === status?.id ? "bg-ink text-bg" : "bg-surface-2 text-ink-2")}
            >
              {k.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <div className="space-y-6">
          {status ? (
            <>
              <KeyStatusCard status={status} me={actor.userId} canAct={false} />
              <Card className="pb-5">
                <CardHeader title="Admin controls" />
                <div className="mt-3 px-5">
                  <KeyAdminTools k={status} />
                </div>
              </Card>
              {history ? (
                <KeyTimeline
                  status={status}
                  initial={history.items}
                  initialCursor={history.next ? { at: history.next.at.toISOString(), id: history.next.id } : null}
                />
              ) : null}
            </>
          ) : null}
        </div>
        <div className="space-y-6">
          <Card className="pb-5">
            <CardHeader
              title="Awaiting confirmation"
              action={queues.awaiting.length ? <Badge tone="amber">{queues.awaiting.length}</Badge> : undefined}
            />
            {queues.awaiting.length === 0 ? (
              <p className="mt-2 px-5 text-sm text-ink-3">Every recorded handover is confirmed.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line px-5">
                {queues.awaiting.map((a) => (
                  <li key={a.movementId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0 truncate">
                      <b>{a.recipientName}</b> hasn't confirmed · {a.keyName}
                    </span>
                    <span className="shrink-0 text-xs text-ink-3" suppressHydrationWarning>
                      {relativeTime(a.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="pb-5">
            <CardHeader title="Disputed handovers" action={openDisputes ? <Badge tone="coral">{openDisputes} open</Badge> : undefined} />
            <div className="mt-3 px-5">
              <DisputeList disputes={queues.disputes} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
