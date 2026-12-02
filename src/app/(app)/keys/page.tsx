import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { KeyStatusCard } from "@/components/keys/key-status-card";
import { KeyTimeline } from "@/components/keys/key-timeline";
import { PendingConfirmationCard } from "@/components/keys/key-actions";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { can } from "@/server/actor";
import { getKeyStatus, listKeys, listMovements, pendingConfirmationsFor } from "@/server/services/keys";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Keys" };

export default async function KeysPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const actor = await requireMember();
  const { key } = await searchParams;
  const [keys, pending] = await Promise.all([listKeys(db), pendingConfirmationsFor(db, actor.userId)]);
  const status = key ? await getKeyStatus(db, key) : (keys[0] ?? null);
  if (!status) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Music room" title="Keys" />
        <EmptyState title="No key sets yet" description="An admin needs to add the music room key." />
      </div>
    );
  }
  const history = await listMovements(db, status.id, { limit: 20 });
  return (
    <div className="space-y-6 md:space-y-8">
      <PageHeader
        eyebrow="Music room"
        title="Where are the keys?"
        description="Live key status and the full handover track. Every record shows who submitted it."
        actions={
          can(actor, "keys.manage") ? (
            <Button asChild variant="outline">
              <Link href="/admin/keys">Manage keys</Link>
            </Button>
          ) : null
        }
      />
      {keys.length > 1 ? (
        <nav className="flex gap-2 overflow-x-auto scrollbar-none" aria-label="Key sets">
          {keys.map((k) => (
            <Link
              key={k.id}
              href={`/keys?key=${k.slug}`}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium",
                k.id === status.id ? "bg-ink text-bg" : "bg-surface-2 text-ink-2 hover:text-ink",
              )}
            >
              {k.name}
            </Link>
          ))}
        </nav>
      ) : null}
      {pending.map((p) => (
        <PendingConfirmationCard key={p.movementId} p={p} />
      ))}
      <KeyStatusCard status={status} me={actor.userId} />
      <KeyTimeline
        status={status}
        initial={history.items}
        initialCursor={history.next ? { at: history.next.at.toISOString(), id: history.next.id } : null}
      />
    </div>
  );
}
