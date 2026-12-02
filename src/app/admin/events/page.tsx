import type { Metadata } from "next";
import { db } from "@/db";
import { listEventsAdmin } from "@/server/services/events";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminEventList } from "@/components/events/admin-event-list";

export const metadata: Metadata = { title: "Events" };

export default async function AdminEventsPage() {
  const actor = await requireAdmin("events.manage");
  const rows = await listEventsAdmin(db, actor);
  return (
    <div>
      <PageHeader eyebrow="// stage manager" title="Events" description="Draft, publish and run the club’s events." />
      <AdminEventList
        events={rows.map((e) => ({
          id: e.id,
          slug: e.slug,
          title: e.title,
          type: e.type,
          status: e.status,
          startsAt: e.startsAt.toISOString(),
          endsAt: e.endsAt.toISOString(),
          venue: e.venue,
          accentColor: e.accentColor,
          goingCount: e.goingCount,
          capacity: e.capacity,
          participantCount: e.participantCount,
        }))}
      />
    </div>
  );
}
