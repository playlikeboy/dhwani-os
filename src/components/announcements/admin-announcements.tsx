"use client";
import * as React from "react";
import { Archive, Megaphone, Pencil, Pin, PinOff, Send } from "lucide-react";
import { Badge, Card, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Field, Input, SwitchRow, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { MicIcon } from "@/components/music/art";
import {
  archiveAnnouncementAction,
  createAnnouncementAction,
  togglePinAction,
  updateAnnouncementAction,
} from "@/server/actions/announcements";
import { relativeTime } from "@/lib/time";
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
};

function Composer() {
  const { exec, pending } = useAction();
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [important, setImportant] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  return (
    <Card className="p-5">
      <p className="label-mono mb-1">// broadcast</p>
      <h2 className="mb-4 text-xl font-semibold">New announcement</h2>
      <div className="space-y-4">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Jam room closed Saturday for maintenance" />
        </Field>
        <Field label="Message">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} className="min-h-32" />
        </Field>
        <div className="divide-y divide-line rounded-2xl bg-surface-2 px-4">
          <SwitchRow label="Important" description="Highlighted in coral on everyone’s dashboard." checked={important} onCheckedChange={setImportant} />
          <SwitchRow label="Pin to top" checked={pinned} onCheckedChange={setPinned} />
        </div>
        <p className="text-xs text-ink-3">Every active member gets an in-app notification (respecting their preferences).</p>
        <Button
          className="w-full sm:w-auto"
          loading={pending === "send"}
          disabled={title.trim().length < 3 || body.trim().length === 0}
          data-sound="off"
          onClick={async () => {
            const r = await exec(
              "send",
              () => createAnnouncementAction({ title, body, scope: "club", priority: important ? "important" : "normal", pinned }),
              { sound: "strum" },
            );
            if (r.ok) {
              setTitle("");
              setBody("");
              setImportant(false);
              setPinned(false);
            }
          }}
        >
          <Send /> Send to the club
        </Button>
      </div>
    </Card>
  );
}

function EditModal({ a, onClose }: { a: AdminAnnouncement; onClose: () => void }) {
  const { exec, pending } = useAction();
  const [title, setTitle] = React.useState(a.title);
  const [body, setBody] = React.useState(a.body);
  const [important, setImportant] = React.useState(a.priority === "important");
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
                updateAnnouncementAction({ announcementId: a.id, title, body, priority: important ? "important" : "normal" }),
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
        <SwitchRow label="Important" checked={important} onCheckedChange={setImportant} />
      </div>
    </Modal>
  );
}

export function AdminAnnouncements({ items }: { items: AdminAnnouncement[] }) {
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
            a.priority === "important" ? "bg-coral/15 text-coral" : "bg-surface-2 text-ink-2",
          )}
        >
          <Megaphone className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-semibold">{a.title}</h3>
            {a.pinned ? <Badge tone="outline">Pinned</Badge> : null}
            {a.scope === "band" ? <Badge tone="sage">{a.bandName ?? "Band"}</Badge> : null}
            {a.archivedAt ? <Badge>Archived</Badge> : null}
          </div>
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
          <p className="mt-2 text-xs text-ink-3">
            {a.authorName} · {relativeTime(new Date(a.createdAt))}
          </p>
        </div>
      </div>
      {!a.archivedAt ? (
        <div className="mt-3 flex flex-wrap justify-end gap-1">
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
        <Composer />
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
