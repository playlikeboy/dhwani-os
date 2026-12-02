import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, inArray } from "drizzle-orm";
import { Megaphone, Pin, Siren } from "lucide-react";
import { db } from "@/db";
import { announcementAcknowledgements } from "@/db/schema";
import { requireMember } from "@/server/session";
import { listAnnouncements } from "@/server/services/announcements";
import { Avatar, Badge, EmptyState, PageHeader } from "@/components/ui/primitives";
import { MicIcon } from "@/components/music/art";
import { AckButton } from "@/components/announcements/ack-button";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  const actor = await requireMember();
  const items = await listAnnouncements(db, actor, { limit: 100, includeExpired: true });
  const ackIds = items.filter((i) => i.requiresAck).map((i) => i.id);
  const acked = new Set(
    ackIds.length
      ? (
          await db
            .select({ id: announcementAcknowledgements.announcementId })
            .from(announcementAcknowledgements)
            .where(and(eq(announcementAcknowledgements.userId, actor.userId), inArray(announcementAcknowledgements.announcementId, ackIds)))
        ).map((r) => r.id)
      : [],
  );
  const now = Date.now();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="// from the mic" title="Announcements" description="Every notice from the club and your bands, newest first." />
      {items.length === 0 ? (
        <EmptyState className="card" art={<MicIcon className="size-12" />} title="All quiet on the mic" description="Club notices will show up here." />
      ) : (
        <ol className="relative space-y-4 before:absolute before:bottom-4 before:left-5 before:top-4 before:w-px before:bg-line">
          {items.map((a) => {
            const expired = a.expiresAt !== null && a.expiresAt.getTime() <= now;
            const Icon = a.priority === "urgent" ? Siren : a.pinned ? Pin : Megaphone;
            return (
              <li key={a.id} id={`a-${a.id}`} className="relative scroll-mt-24 pl-14">
                <span
                  className={cn(
                    "absolute left-0 top-3 flex size-10 items-center justify-center rounded-2xl ring-4 ring-bg",
                    a.priority === "urgent" ? "bg-coral text-coral-ink" : a.priority === "important" ? "bg-amber text-[#1a1203]" : "bg-surface-2 text-ink-2",
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <article className={cn("card p-5 target:ring-2 target:ring-lime", expired && "opacity-60")}>
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    {a.priority !== "normal" ? (
                      <Badge tone={a.priority === "urgent" ? "coral" : "amber"}>{a.priority === "urgent" ? "Urgent" : "Important"}</Badge>
                    ) : null}
                    {a.pinned ? <Badge tone="outline">Pinned</Badge> : null}
                    {a.scope === "band" && a.bandName ? (
                      <Link href={`/bands/${a.bandSlug}`}>
                        <Badge tone="sage">{a.bandName}</Badge>
                      </Link>
                    ) : null}
                    {a.audience === "core_team" ? <Badge tone="outline">Core team</Badge> : null}
                    {expired ? <Badge>Expired</Badge> : null}
                  </div>
                  <h2 className="text-lg font-semibold leading-snug">{a.title}</h2>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-2">{a.body}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="flex items-center gap-2 text-xs text-ink-3">
                      <Avatar name={a.authorName} src={a.authorImage} size="xs" />
                      {a.authorName} · {formatDateTime(a.startsAt)}
                      {a.expiresAt && !expired ? ` · until ${formatDateTime(a.expiresAt)}` : ""}
                    </p>
                    {a.requiresAck && !expired ? <AckButton id={a.id} acknowledged={acked.has(a.id)} /> : null}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
