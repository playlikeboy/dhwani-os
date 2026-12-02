import { Users } from "lucide-react";
import type { MeetingSummary } from "@/server/services/meetings";
import { Card, CardHeader, EmptyState, TextLink } from "@/components/ui/primitives";
import { MeetingCard, toCardData } from "./meeting-card";

/** Dashboard card: your next meetings. Pass listMeetingsForUser(db, actor, { scope: "upcoming", limit: 3 }). */
export function UpcomingMeetingsCard({ meetings, className }: { meetings: MeetingSummary[]; className?: string }) {
  const next = meetings.filter((m) => m.status === "scheduled").slice(0, 3);
  return (
    <Card className={className}>
      <CardHeader eyebrow="// club meetings" title="Upcoming meetings" action={<TextLink href="/meetings">All meetings</TextLink>} />
      {next.length === 0 ? (
        <EmptyState
          art={<Users className="size-10" />}
          title="No meetings scheduled"
          description="When the club calls a meeting, it shows up here with an RSVP."
          className="py-8"
        />
      ) : (
        <ul className="space-y-2 p-3">
          {next.map((m) => (
            <li key={m.id}>
              <MeetingCard m={toCardData(m)} href={`/meetings/${m.id}`} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
