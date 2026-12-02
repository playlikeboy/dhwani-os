"use client";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export function IcsButton({
  event,
}: {
  event: { id: string; title: string; description: string; venue: string; startsAt: string; endsAt: string; url: string };
}) {
  const download = () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Dhwani OS//Events//EN",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:${event.id}@dhwani-os`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(new Date(event.startsAt))}`,
      `DTEND:${stamp(new Date(event.endsAt))}`,
      `SUMMARY:${esc(event.title)}`,
      `DESCRIPTION:${esc(`${event.description.slice(0, 800)}\n\n${event.url}`)}`,
      `LOCATION:${esc(event.venue)}`,
      `URL:${event.url}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${event.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.ics`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <Button variant="outline" onClick={download}>
      <CalendarPlus /> Add to calendar
    </Button>
  );
}
