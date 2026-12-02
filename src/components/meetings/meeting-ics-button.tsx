"use client";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadIcs } from "@/components/bookings/ics";

export function MeetingIcsButton({
  meeting,
}: {
  meeting: { id: string; version: number; title: string; startsAt: string; endsAt: string; location: string; agenda: string | null };
}) {
  return (
    <Button
      variant="outline"
      onClick={() =>
        downloadIcs({
          id: `meeting-${meeting.id}-v${meeting.version}`,
          title: meeting.title,
          startsAt: new Date(meeting.startsAt),
          endsAt: new Date(meeting.endsAt),
          location: meeting.location,
          description: meeting.agenda ?? undefined,
          url: `${window.location.origin}/meetings/${meeting.id}`,
        })
      }
    >
      <CalendarPlus /> Add to calendar
    </Button>
  );
}
