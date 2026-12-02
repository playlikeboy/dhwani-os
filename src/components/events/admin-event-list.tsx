"use client";
import * as React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/form";
import { Cassette } from "@/components/music/art";
import { formatDateTime } from "@/lib/time";
import { DateBlock } from "./date-block";
import { EventForm } from "./event-form";
import { EVENT_TYPE_LABELS, STATUS_TONE, type EventTypeKey } from "./labels";

export type AdminEventRow = {
  id: string;
  slug: string;
  title: string;
  type: EventTypeKey;
  status: "draft" | "published" | "cancelled" | "completed";
  startsAt: string;
  endsAt: string;
  venue: string;
  accentColor: string;
  goingCount: number;
  capacity: number | null;
  participantCount: number;
};

export function AdminEventList({ events }: { events: AdminEventRow[] }) {
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState<"upcoming" | "drafts" | "past" | "all">("upcoming");
  const now = Date.now();
  const shown = events.filter((e) => {
    const end = new Date(e.endsAt).getTime();
    if (filter === "drafts") return e.status === "draft";
    if (filter === "upcoming") return end > now && e.status !== "cancelled";
    if (filter === "past") return end <= now;
    return true;
  });
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          aria-label="Filter events"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "upcoming", label: "Upcoming" },
            { value: "drafts", label: "Drafts" },
            { value: "past", label: "Past" },
            { value: "all", label: "All" },
          ]}
        />
        <Modal
          open={open}
          onOpenChange={setOpen}
          title="New event"
          description="Saved as a draft. Publish it when it’s ready — members get notified."
          size="lg"
          trigger={
            <Button data-sound="strum">
              <Plus /> New event
            </Button>
          }
        >
          <EventForm onDone={() => setOpen(false)} />
        </Modal>
      </div>
      {shown.length === 0 ? (
        <EmptyState art={<Cassette className="w-44" />} title="Nothing here" description="Create an event to fill the calendar." className="card" />
      ) : (
        <ul className="space-y-2">
          {shown.map((e) => (
            <li key={e.id}>
              <Link
                href={`/admin/events/${e.id}`}
                className="card flex items-center gap-3 p-3 transition-transform hover:-translate-y-0.5 sm:gap-4 sm:p-4"
              >
                <DateBlock date={new Date(e.startsAt)} accent={e.accentColor} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{e.title}</p>
                    <Badge tone={STATUS_TONE[e.status]} className="capitalize">
                      {e.status}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-ink-3">
                    {EVENT_TYPE_LABELS[e.type]} · {formatDateTime(new Date(e.startsAt))} · {e.venue}
                  </p>
                </div>
                <div className="hidden text-right text-xs text-ink-3 sm:block">
                  <p>
                    <b className="text-ink">{e.goingCount}</b>
                    {e.capacity ? `/${e.capacity}` : ""} going
                  </p>
                  <p>{e.participantCount} in lineup</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
