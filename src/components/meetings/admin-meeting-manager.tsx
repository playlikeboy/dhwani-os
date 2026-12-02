"use client";
import * as React from "react";
import { BellRing, CalendarClock, CheckCircle2, Pencil, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { useAction } from "@/components/events/use-action";
import {
  cancelMeetingAction,
  completeMeetingAction,
  publishMeetingAction,
  rescheduleMeetingAction,
} from "@/server/actions/meetings";
import { formatHm, localDateOf, toLocalParts } from "@/lib/time";
import { MeetingForm, type MeetingFormInitial } from "./meeting-form";

type Props = {
  meeting: {
    id: string;
    status: "draft" | "scheduled" | "cancelled" | "completed";
    startsAt: string;
    endsAt: string;
    started: boolean;
  };
  form: MeetingFormInitial;
  bands: Array<{ id: string; name: string }>;
};

/** Admin control bar: publish, edit, reschedule, cancel, complete. */
export function AdminMeetingActions({ meeting, form, bands }: Props) {
  const { exec, pending } = useAction();
  const [editOpen, setEditOpen] = React.useState(false);
  const [moveOpen, setMoveOpen] = React.useState(false);
  const closed = meeting.status === "cancelled" || meeting.status === "completed";
  return (
    <div className="flex flex-wrap gap-2">
      {meeting.status === "draft" ? (
        <Button
          loading={pending === "publish"}
          onClick={() => exec("publish", () => publishMeetingAction(meeting.id), { sound: "strum" })}
          data-sound="off"
        >
          <Send /> Publish &amp; invite
        </Button>
      ) : null}
      {!closed ? (
        <>
          <Modal
            open={editOpen}
            onOpenChange={setEditOpen}
            title="Edit meeting"
            description={meeting.status === "scheduled" ? "Participants are told about location, agenda or document changes." : undefined}
            size="lg"
            trigger={
              <Button variant="outline">
                <Pencil /> Edit
              </Button>
            }
          >
            <MeetingForm bands={bands} initial={form} onDone={() => setEditOpen(false)} />
          </Modal>
          <Modal
            open={moveOpen}
            onOpenChange={setMoveOpen}
            title="Reschedule"
            description={
              meeting.status === "scheduled"
                ? "Everyone invited is notified. Old reminders are cancelled and new ones scheduled."
                : "Change the draft's time."
            }
            trigger={
              <Button variant="outline">
                <CalendarClock /> Reschedule
              </Button>
            }
          >
            <RescheduleForm meetingId={meeting.id} startsAt={meeting.startsAt} endsAt={meeting.endsAt} onDone={() => setMoveOpen(false)} />
          </Modal>
          {meeting.status === "scheduled" && meeting.started ? (
            <Button
              variant="secondary"
              loading={pending === "complete"}
              onClick={() => exec("complete", () => completeMeetingAction(meeting.id))}
            >
              <CheckCircle2 /> Mark completed
            </Button>
          ) : null}
          <ConfirmDialog
            trigger={
              <Button variant="danger">
                <XCircle /> Cancel meeting
              </Button>
            }
            title="Cancel this meeting?"
            description={meeting.status === "scheduled" ? "Everyone invited gets a cancellation notice with your reason." : "The draft will be closed."}
            tone="danger"
            confirmLabel="Cancel meeting"
            reason={{ label: "Reason", required: true, placeholder: "e.g. Room unavailable — new date soon" }}
            onConfirm={async (reason) => {
              const r = await exec("cancel", () => cancelMeetingAction({ meetingId: meeting.id, reason }), { sound: "close" });
              return r.ok;
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function RescheduleForm({ meetingId, startsAt, endsAt, onDone }: { meetingId: string; startsAt: string; endsAt: string; onDone: () => void }) {
  const { exec, pending } = useAction();
  const s = new Date(startsAt);
  const e = new Date(endsAt);
  const [v, setV] = React.useState({
    date: localDateOf(s),
    startTime: formatHm(toLocalParts(s).minuteOfDay),
    endTime: formatHm(toLocalParts(e).minuteOfDay),
    note: "",
  });
  return (
    <form
      className="space-y-4"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const r = await exec("move", () => rescheduleMeetingAction({ meetingId, ...v, note: v.note || null }), { sound: "strum" });
        if (r.ok) onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Date">
          <Input type="date" value={v.date} onChange={(x) => setV({ ...v, date: x.target.value })} required />
        </Field>
        <Field label="Starts (IST)">
          <Input type="time" step={300} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x.target.value })} required />
        </Field>
        <Field label="Ends (IST)">
          <Input type="time" step={300} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x.target.value })} required />
        </Field>
      </div>
      <Field label="Note to participants" optional>
        <Textarea rows={2} maxLength={300} value={v.note} onChange={(x) => setV({ ...v, note: x.target.value })} placeholder="Why it moved" />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" loading={pending === "move"} data-sound="off">
          <BellRing /> Reschedule &amp; notify
        </Button>
      </div>
    </form>
  );
}
