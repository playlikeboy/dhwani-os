import type { Metadata } from "next";
import { db } from "@/db";
import { ackCounts, listAnnouncementsAdmin } from "@/server/services/announcements";
import { can } from "@/server/actor";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminAnnouncements } from "@/components/announcements/admin-announcements";

export const metadata: Metadata = { title: "Announcements" };

export default async function AdminAnnouncementsPage() {
  const actor = await requireAdmin("announcements.manage");
  const rows = await listAnnouncementsAdmin(db, actor, { limit: 200 });
  const acks = await ackCounts(
    db,
    rows.filter((r) => r.requiresAck).map((r) => r.id),
  );
  return (
    <div>
      <PageHeader eyebrow="// public address" title="Announcements" description="Club-wide notices. Important and urgent ones are pinned to every dashboard as banners." />
      <AdminAnnouncements
        canBroadcast={can(actor, "communications.send")}
        items={rows.map((a) => ({
          id: a.id,
          title: a.title,
          body: a.body,
          scope: a.scope,
          bandName: a.bandName,
          priority: a.priority,
          pinned: a.pinned,
          authorName: a.authorName,
          createdAt: a.createdAt.toISOString(),
          archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
          audience: a.audience,
          startsAt: a.startsAt.toISOString(),
          expiresAt: a.expiresAt ? a.expiresAt.toISOString() : null,
          requiresAck: a.requiresAck,
          sendEmail: a.sendEmail,
          deliveredAt: a.deliveredAt ? a.deliveredAt.toISOString() : null,
          ackCount: acks.get(a.id) ?? 0,
        }))}
      />
    </div>
  );
}
