import type { Metadata } from "next";
import { db } from "@/db";
import { listAnnouncementsAdmin } from "@/server/services/announcements";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminAnnouncements } from "@/components/announcements/admin-announcements";

export const metadata: Metadata = { title: "Announcements" };

export default async function AdminAnnouncementsPage() {
  const actor = await requireAdmin("announcements.manage");
  const rows = await listAnnouncementsAdmin(db, actor, { limit: 200 });
  return (
    <div>
      <PageHeader eyebrow="// public address" title="Announcements" description="Club-wide notices. Members are notified in-app." />
      <AdminAnnouncements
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
        }))}
      />
    </div>
  );
}
