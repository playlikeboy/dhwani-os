"use client";
import * as React from "react";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/primitives";
import { Cassette } from "@/components/music/art";
import { MeetingCard, type MeetingCardData } from "./meeting-card";
import { MeetingForm } from "./meeting-form";

export function AdminMeetingList({ meetings, bands }: { meetings: MeetingCardData[]; bands: Array<{ id: string; name: string }> }) {
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState<"upcoming" | "drafts" | "past" | "all">("upcoming");
  const [now] = React.useState(() => Date.now());
  const shown = meetings.filter((m) => {
    const end = new Date(m.endsAt).getTime();
    if (filter === "drafts") return m.status === "draft";
    if (filter === "upcoming") return m.status === "scheduled" && end > now;
    if (filter === "past") return end <= now || m.status === "cancelled" || m.status === "completed";
    return true;
  });
  const drafts = meetings.filter((m) => m.status === "draft").length;
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          aria-label="Filter meetings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "upcoming", label: "Upcoming" },
            { value: "drafts", label: drafts ? `Drafts · ${drafts}` : "Drafts" },
            { value: "past", label: "Past" },
            { value: "all", label: "All" },
          ]}
        />
        <Modal
          open={open}
          onOpenChange={setOpen}
          title="Schedule a meeting"
          description="Publish to invite people — they get in-app, push and email invitations, plus reminders."
          size="lg"
          trigger={
            <Button data-sound="strum">
              <CalendarPlus /> Schedule meeting
            </Button>
          }
        >
          <MeetingForm bands={bands} onDone={() => setOpen(false)} />
        </Modal>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          art={<Cassette className="w-44" />}
          title={filter === "drafts" ? "No drafts" : "Nothing on the agenda"}
          description="Schedule a meeting to bring the club together."
          className="card"
        />
      ) : (
        <ul className="space-y-2">
          {shown.map((m) => (
            <li key={m.id}>
              <MeetingCard m={m} href={`/admin/meetings/${m.id}`} admin />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
