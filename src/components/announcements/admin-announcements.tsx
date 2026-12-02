"use client";
import * as React from "react";
import { Archive, CheckCheck, Clock, Mail, Megaphone, Pencil, Pin, PinOff, Send, Siren } from "lucide-react";
import { Badge, Card, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Field, Input, Segmented, SwitchRow, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { MicIcon } from "@/components/music/art";
import {
  acknowledgementSummaryAction,
  archiveAnnouncementAction,
  createAnnouncementAction,
  togglePinAction,
  updateAnnouncementAction,
} from "@/server/actions/announcements";
import { formatDateTime, fromLocal, parseHm, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/events/use-action";

export type AdminAnnouncement = {
  id: string;
  title: string;
  body: string;
  scope: "club" | "band";
  bandName: string | null;
  priority: "normal" | "important" | "urgent";
  pinned: boolean;
  authorName: string;
  createdAt: string;
  archivedAt: string | null;
  audience: string;
  startsAt: string;
  expiresAt: string | null;
  requiresAck: boolean;
  sendEmail: boolean;
  deliveredAt: string | null;
  ackCount: number;
};

type Priority = AdminAnnouncement["priority"];

const PRIORITY_STYLE: Record<Priority, string> = {
  normal: "bg-surface-2 text-ink-2",
  important: "bg-amber/15 text-amber",
  urgent: "bg-coral/15 text-coral",
};

/** "YYYY-MM-DD" + "HH:mm" in IST → Date, or null when blank. */
function istDate(date: string, time: string): Date | null {
  if (!date) return null;
  return fromLocal(date, /^\d{2}:\d{2}$/.test(time) ? parseHm(time) : 0);
}

function Composer({ canBroadcast }: { canBroadcast: boolean }) {
  const { exec, pending } = useAction();
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [priority, setPriority] = React.useState<Priority>("normal");
  const [pinned, setPinned] = React.useState(false);
  const [audience, setAudience] = React.useState<"all_active" | "core_team">("all_active");
  const [requiresAck, setRequiresAck] = React.useState(false);
  const [sendEmail, setSendEmail] = React.useState(false);
  const [later, setLater] = React.useState(false);
  const [startDate, setStartDate] = React.useState("");
  const [startTime, setStartTime] = React.useState("09:00");
  const [expDate, setExpDate] = React.useState("");
  const [expTime, setExpTime] = React.useState("23:59");
  const startsAt = later ? istDate(startDate, startTime) : null;
  const expiresAt = istDate(expDate, expTime);
  const emails = priority === "urgent" || sendEmail;
  const reset = () => {
    setTitle("");
    setBody("");
    setPriority("normal");
    setPinned(false);
    setRequiresAck(false);
    setSendEmail(false);
    setLater(false);
    setStartDate("");
    setExpDate("");
  };
  return (
    <Card className="p-5">
      <p className="label-mono mb-1">// broadcast</p>
      <h2 className="mb-4 text-xl font-semibold">New announcement</h2>
      <div className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Music room closed Saturday for maintenance" />
        </Field>
        <Field label="Message">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} className="min-h-32" />
        </Field>
        <Field label="Priority">
          <Segmented
            aria-label="Priority"
            className="w-full [&>button]:flex-1"
            value={priority}
            onChange={setPriority}
            options={[
              { value: "normal", label: "Normal" },
              { value: "important", label: "Important" },
              ...(canBroadcast ? [{ value: "urgent" as const, label: "Urgent" }] : []),
            ]}
          />
        </Field>
        <p className="-mt-2 text-xs text-ink-3">
          {priority === "urgent"
            ? "Coral banner on every dashboard, push + email to everyone — even members who muted announcements."
            : priority === "important"
              ? "Amber banner on dashboards until it expires, plus an in-app/push alert."
              : "Appears in the announcement feed with an in-app alert (respects preferences)."}
        </p>
        <Field label="Audience">
          <Segmented
            aria-label="Audience"
            className="w-full [&>button]:flex-1"
            value={audience}
            onChange={setAudience}
            options={[
              { value: "all_active", label: "All members" },
              { value: "core_team", label: "Core team" },
            ]}
          />
        </Field>
        <div className="divide-y divide-line rounded-2xl bg-surface-2 px-4">
          <SwitchRow label="Require acknowledgement" description="Members tap “Got it”; you see who has." checked={requiresAck} onCheckedChange={setRequiresAck} />
          {canBroadcast ? (
            <SwitchRow
              label="Also email"
              description={priority === "urgent" ? "Urgent notices are always emailed." : "Send a branded email copy."}
              checked={emails}
              onCheckedChange={setSendEmail}
            />
          ) : null}
          <SwitchRow label="Pin to top" checked={pinned} onCheckedChange={setPinned} />
          <SwitchRow label="Schedule for later" checked={later} onCheckedChange={setLater} />
        </div>
        {later ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date">
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="Time (IST)">
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </Field>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Expires" optional>
            <Input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
          </Field>
          <Field label="Time (IST)">
            <Input type="time" value={expTime} onChange={(e) => setExpTime(e.target.value)} disabled={!expDate} />
          </Field>
        </div>
        <Button
          className="w-full sm:w-auto"
          variant={priority === "urgent" ? "coral" : "primary"}
          loading={pending === "send"}
          disabled={title.trim().length < 3 || body.trim().length === 0 || (later && !startsAt)}
          data-sound="off"
          onClick={async () => {
            const r = await exec(
              "send",
              () =>
                createAnnouncementAction({
                  title,
                  body,
                  scope: "club",
                  priority,
                  pinned,
                  audience,
                  requiresAck,
                  sendEmail: emails,
                  startsAt: startsAt?.toISOString() ?? null,
                  expiresAt: expiresAt?.toISOString() ?? null,
                }),
              { sound: "strum", success: later ? "Scheduled" : "Announcement sent" },
            );
            if (r.ok) reset();
          }}
        >
          {priority === "urgent" ? <Siren /> : later ? <Clock /> : <Send />} {later ? "Schedule announcement" : "Publish"}
        </Button>
      </div>
    </Card>
  );
}

function AckList({ id, count }: { id: string; count: number }) {
  const [open, setOpen] = React.useState(false);
  const [data, setData] = React.useState<{ acked: Array<{ userId: string; name: string; at: Date }>; targetCount: number } | null>(null);
  return (
    <Modal
      open={open}
      onOpenChange={async (o) => {
        setOpen(o);
        if (o && !data) {
          const r = await acknowledgementSummaryAction(id);
          if (r.ok) setData(r.data);
        }
      }}
      trigger={
        <Button variant="ghost" size="sm">
          <CheckCheck /> {count} acknowledged
        </Button>
      }
      title="Acknowledgements"
      description={data ? `${data.acked.length} of ${data.targetCount} members` : "Loading…"}
    >
      <ul className="max-h-80 divide-y divide-line overflow-y-auto text-sm">
        {data?.acked.map((a) => (
          <li key={a.userId} className="flex justify-between py-2">
            <span>{a.name}</span>
            <span className="text-ink-3">{formatDateTime(new Date(a.at))}</span>
          </li>
        ))}
        {data && data.acked.length === 0 ? <li className="py-2 text-ink-3">Nobody yet.</li> : null}
      </ul>
    </Modal>
  );
}

function EditModal({ a, onClose }: { a: AdminAnnouncement; onClose: () => void }) {
  const { exec, pending } = useAction();
  const [title, setTitle] = React.useState(a.title);
  const [body, setBody] = React.useState(a.body);
  const [priority, setPriority] = React.useState<Priority>(a.priority);
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit announcement"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={pending === "save"}
            onClick={async () => {
              const r = await exec("save", () =>
                updateAnnouncementAction({ announcementId: a.id, title, body, priority }),
              );
              if (r.ok) onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} />
        </Field>
        <Field label="Message">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-32" maxLength={5000} />
        </Field>
        <Segmented
          aria-label="Priority"
          className="w-full [&>button]:flex-1"
          value={priority}
          onChange={setPriority}
          options={[
            { value: "normal", label: "Normal" },
            { value: "important", label: "Important" },
            { value: "urgent", label: "Urgent" },
          ]}
        />
      </div>
    </Modal>
  );
}

export function AdminAnnouncements({ items, canBroadcast = false }: { items: AdminAnnouncement[]; canBroadcast?: boolean }) {
  const { exec, pending } = useAction();
  const [editing, setEditing] = React.useState<AdminAnnouncement | null>(null);
  const live = items.filter((a) => !a.archivedAt);
  const archived = items.filter((a) => a.archivedAt);
  const row = (a: AdminAnnouncement) => (
    <li key={a.id} className={cn("card p-4", a.archivedAt && "opacity-60")}>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            PRIORITY_STYLE[a.priority],
          )}
        >
          {a.priority === "urgent" ? <Siren className="size-5" /> : <Megaphone className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-semibold">{a.title}</h3>
            {a.priority !== "normal" ? <Badge tone={a.priority === "urgent" ? "coral" : "amber"}>{a.priority === "urgent" ? "Urgent" : "Important"}</Badge> : null}
            {a.pinned ? <Badge tone="outline">Pinned</Badge> : null}
            {a.audience === "core_team" ? <Badge tone="outline">Core team</Badge> : null}
            {!a.deliveredAt && !a.archivedAt && new Date(a.startsAt).getTime() > Date.now() ? (
              <Badge tone="amber">
                <Clock className="size-3" /> {formatDateTime(new Date(a.startsAt))}
              </Badge>
            ) : null}
            {a.sendEmail || a.priority === "urgent" ? (
              <Badge tone="neutral">
                <Mail className="size-3" /> Email
              </Badge>
            ) : null}
            {a.expiresAt && new Date(a.expiresAt).getTime() < Date.now() ? <Badge>Expired</Badge> : null}
            {a.scope === "band" ? <Badge tone="sage">{a.bandName ?? "Band"}</Badge> : null}
            {a.archivedAt ? <Badge>Archived</Badge> : null}
          </div>
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
          <p className="mt-2 text-xs text-ink-3">
            {a.authorName} · {relativeTime(new Date(a.createdAt))}
            {a.expiresAt ? ` · until ${formatDateTime(new Date(a.expiresAt))}` : ""}
          </p>
        </div>
      </div>
      {!a.archivedAt ? (
        <div className="mt-3 flex flex-wrap justify-end gap-1">
          {a.requiresAck ? <AckList id={a.id} count={a.ackCount} /> : null}
          <Button variant="ghost" size="sm" loading={pending === `pin-${a.id}`} onClick={() => exec(`pin-${a.id}`, () => togglePinAction(a.id), { success: false, sound: "toggle" })}>
            {a.pinned ? <PinOff /> : <Pin />} {a.pinned ? "Unpin" : "Pin"}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>
            <Pencil /> Edit
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm" className="text-danger">
                <Archive /> Archive
              </Button>
            }
            title="Archive this announcement?"
            description="It disappears from members’ feeds. The record is kept."
            confirmLabel="Archive"
            tone="danger"
            onConfirm={async () => (await exec(`arch-${a.id}`, () => archiveAnnouncementAction(a.id))).ok}
          />
        </div>
      ) : null}
    </li>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[24rem_1fr]">
      <div className="lg:sticky lg:top-6 lg:self-start">
        <Composer canBroadcast={canBroadcast} />
      </div>
      <div className="space-y-6">
        {live.length === 0 ? (
          <EmptyState art={<MicIcon className="size-12" />} title="No live announcements" description="Compose one to reach every member." className="card" />
        ) : (
          <ul className="space-y-3">{live.map(row)}</ul>
        )}
        {archived.length > 0 ? (
          <details>
            <summary className="label-mono cursor-pointer">// archived ({archived.length})</summary>
            <ul className="mt-3 space-y-3">{archived.map(row)}</ul>
          </details>
        ) : null}
      </div>
      {editing ? <EditModal a={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
