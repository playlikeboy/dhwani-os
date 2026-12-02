import type { Metadata } from "next";
import { db } from "@/db";
import { listBandsForMeetings, listMeetingsAdmin } from "@/server/services/meetings";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminMeetingList } from "@/components/meetings/admin-meeting-list";
import { toCardData } from "@/components/meetings/meeting-card";

export const metadata: Metadata = { title: "Meetings" };

export default async function AdminMeetingsPage() {
  const actor = await requireAdmin("meetings.manage");
  const [rows, bands] = await Promise.all([listMeetingsAdmin(db, actor), listBandsForMeetings(db, actor)]);
  return (
    <div>
      <PageHeader
        eyebrow="// the green room"
        title="Meetings"
        description="Call club meetings, invite the right people, and track who’s coming. Reminders go out automatically."
      />
      <AdminMeetingList meetings={rows.map(toCardData)} bands={bands} />
    </div>
  );
}
