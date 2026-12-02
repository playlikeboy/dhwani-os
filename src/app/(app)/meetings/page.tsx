import type { Metadata } from "next";
import { CalendarClock } from "lucide-react";
import { db } from "@/db";
import { listMeetingsForUser } from "@/server/services/meetings";
import { requireMember } from "@/server/session";
import { can } from "@/server/actor";
import { EmptyState, PageHeader, TextLink } from "@/components/ui/primitives";
import { FloatingNotes } from "@/components/music/art";
import { MeetingCard, toCardData } from "@/components/meetings/meeting-card";

export const metadata: Metadata = { title: "Meetings" };

export default async function MeetingsPage() {
  const actor = await requireMember();
  const [upcoming, past] = await Promise.all([
    listMeetingsForUser(db, actor, { scope: "upcoming" }),
    listMeetingsForUser(db, actor, { scope: "past", limit: 20 }),
  ]);
  const needsReply = upcoming.filter((m) => m.status === "scheduled" && !m.myRsvp).length;
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// club meetings"
        title="Meetings"
        description={
          needsReply > 0
            ? `${needsReply} meeting${needsReply > 1 ? "s need" : " needs"} your RSVP.`
            : "Club meetings you’re invited to. RSVP so the core team can plan."
        }
        actions={can(actor, "meetings.manage") ? <TextLink href="/admin/meetings">Manage meetings</TextLink> : null}
      />
      <section>
        <h2 className="label-mono mb-3">// upcoming</h2>
        {upcoming.length === 0 ? (
          <EmptyState
            art={<FloatingNotes className="w-32" />}
            title="No meetings on the horizon"
            description="When the club calls a meeting, it appears here — you’ll also get a notification."
            className="card"
          />
        ) : (
          <ul className="space-y-2">
            {upcoming.map((m) => (
              <li key={m.id}>
                <MeetingCard m={toCardData(m)} href={`/meetings/${m.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {past.length > 0 ? (
        <section>
          <h2 className="label-mono mb-3 flex items-center gap-2">
            <CalendarClock className="size-3.5" /> // past
          </h2>
          <ul className="space-y-2 opacity-80">
            {past.map((m) => (
              <li key={m.id}>
                <MeetingCard m={toCardData(m)} href={`/meetings/${m.id}`} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
