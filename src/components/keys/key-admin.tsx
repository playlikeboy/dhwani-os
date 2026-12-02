"use client";
import * as React from "react";
import { AlertTriangle, Check, Download, NotebookPen, PackageSearch, Plus, ShieldCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Badge, Card } from "@/components/ui/primitives";
import { MemberPicker, type PickedMember } from "@/components/bookings/member-picker";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { formatDateTime, relativeTime } from "@/lib/time";
import {
  adminAddKeyNoteAction,
  adminCorrectHolderAction,
  adminMarkMissingAction,
  adminMarkRecoveredAction,
  adminOfflineHandoverAction,
  createClubKeyAction,
  resolveKeyDisputeAction,
} from "@/server/actions/keys";
import type { KeyStatusView } from "@/server/services/keys";

type Tool = "correct" | "offline" | "missing" | "recovered" | "note" | null;

/** Admin toolbox for one key set. Every action appends to history; nothing is edited or deleted. */
export function KeyAdminTools({ k }: { k: KeyStatusView }) {
  const [tool, setTool] = React.useState<Tool>(null);
  const [who, setWho] = React.useState<PickedMember[]>([]);
  const [from, setFrom] = React.useState<PickedMember[]>([]);
  const [text, setText] = React.useState("");
  const [when, setWhen] = React.useState("");
  const { exec, pending } = useAdminAction();
  const close = () => {
    setTool(null);
    setWho([]);
    setFrom([]);
    setText("");
    setWhen("");
  };
  const submit = async () => {
    const to = who[0]?.userId ?? null;
    let r: { ok: boolean };
    switch (tool) {
      case "correct":
        r = await exec("go", () => adminCorrectHolderAction({ keyId: k.id, toUserId: to, reason: text }));
        break;
      case "offline":
        r = await exec("go", () =>
          adminOfflineHandoverAction({
            keyId: k.id,
            fromUserId: from[0]?.userId ?? null,
            toUserId: to,
            note: text || undefined,
            occurredAt: when ? new Date(when).toISOString() : undefined,
          }),
        );
        break;
      case "missing":
        r = await exec("go", () => adminMarkMissingAction({ keyId: k.id, note: text }));
        break;
      case "recovered":
        r = await exec("go", () => adminMarkRecoveredAction({ keyId: k.id, toUserId: to, note: text || undefined }));
        break;
      case "note":
        r = await exec("go", () => adminAddKeyNoteAction({ keyId: k.id, note: text }));
        break;
      default:
        return;
    }
    if (r.ok) close();
  };
  const TITLES: Record<Exclude<Tool, null>, { title: string; desc: string; cta: string }> = {
    correct: { title: "Correct current holder", desc: "Appends a correction. The inaccurate record stays visible in history.", cta: "Record correction" },
    offline: { title: "Record offline handover", desc: "A handover that happened without the app. Recorded under your name as verified by an admin.", cta: "Record handover" },
    missing: { title: "Mark keys missing", desc: "Every active member is alerted (in-app, push and email).", cta: "Mark missing" },
    recovered: { title: "Mark keys recovered", desc: "Optionally record who has them now.", cta: "Mark recovered" },
    note: { title: "Add admin note", desc: "Shown on the timeline. Doesn't change the holder.", cta: "Add note" },
  };
  const needsText = tool === "correct" || tool === "missing" || tool === "note";
  const valid =
    (tool === "correct" && text.trim().length >= 5) ||
    (tool === "offline" && who.length === 1) ||
    (tool === "missing" && text.trim().length >= 5) ||
    tool === "recovered" ||
    (tool === "note" && text.trim().length >= 2);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setTool("correct")}>
        <Wrench /> Correct holder
      </Button>
      <Button variant="outline" onClick={() => setTool("offline")}>
        <ShieldCheck /> Offline handover
      </Button>
      {k.status === "missing" ? (
        <Button onClick={() => setTool("recovered")}>
          <PackageSearch /> Mark recovered
        </Button>
      ) : (
        <Button variant="danger" onClick={() => setTool("missing")}>
          <AlertTriangle /> Mark missing
        </Button>
      )}
      <Button variant="ghost" onClick={() => setTool("note")}>
        <NotebookPen /> Add note
      </Button>
      {tool ? (
        <Modal
          open
          onOpenChange={(o) => (!o ? close() : null)}
          title={TITLES[tool].title}
          description={TITLES[tool].desc}
          footer={
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant={tool === "missing" ? "coral" : "primary"} disabled={!valid} loading={pending === "go"} onClick={submit}>
                <Check /> {TITLES[tool].cta}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {tool === "offline" ? (
              <Field label="Handed over by (optional)">
                <MemberPicker value={from} onChange={setFrom} single max={1} placeholder="Previous holder…" />
              </Field>
            ) : null}
            {tool === "correct" || tool === "offline" || tool === "recovered" ? (
              <Field label={tool === "correct" ? "Actual holder (leave empty for “unknown”)" : tool === "recovered" ? "Now with (optional)" : "Received by"}>
                <MemberPicker value={who} onChange={setWho} single max={1} placeholder="Search members…" />
              </Field>
            ) : null}
            {tool === "offline" ? (
              <Field label="When (optional)" hint="Defaults to now">
                <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
              </Field>
            ) : null}
            <Field label={needsText ? (tool === "note" ? "Note" : "Reason") : "Note (optional)"}>
              <Textarea rows={3} maxLength={tool === "note" ? 1000 : 500} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

export function AddKeySetButton() {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const { exec, pending } = useAdminAction();
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Add a key set"
      description="e.g. instrument storage key, rehearsal room key."
      trigger={
        <Button variant="outline">
          <Plus /> Add key set
        </Button>
      }
      footer={
        <Button
          disabled={name.trim().length < 2}
          loading={pending === "create"}
          onClick={async () => {
            const r = await exec("create", () => createClubKeyAction({ name, description: description || undefined }));
            if (r.ok) {
              setOpen(false);
              setName("");
              setDescription("");
            }
          }}
        >
          Add key set
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Description (optional)">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
        </Field>
      </div>
    </Modal>
  );
}

export function ExportKeyHistoryButton() {
  return (
    <Button asChild variant="ghost">
      <a href="/admin/keys/export" download>
        <Download /> Export CSV
      </a>
    </Button>
  );
}

export type DisputeRow = {
  id: string;
  reason: string;
  status: "open" | "resolved";
  createdAt: Date;
  raisedByName: string;
  keyName: string;
  resolutionNote: string | null;
  resolvedAt: Date | null;
};

export function DisputeList({ disputes }: { disputes: DisputeRow[] }) {
  const { exec, pending } = useAdminAction();
  const [note, setNote] = React.useState<Record<string, string>>({});
  if (disputes.length === 0) return <p className="text-sm text-ink-3">No disputes. 🎉</p>;
  return (
    <ul className="space-y-3">
      {disputes.map((d) => (
        <li key={d.id}>
          <Card className={d.status === "open" ? "border-coral/40 p-4" : "p-4 opacity-80"}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={d.status === "open" ? "coral" : "neutral"}>{d.status === "open" ? "Open" : "Resolved"}</Badge>
              <span className="text-sm font-semibold">{d.raisedByName}</span>
              <span className="text-xs text-ink-3" suppressHydrationWarning>
                · {d.keyName} · {relativeTime(new Date(d.createdAt))}
              </span>
            </div>
            <p className="mt-2 text-sm">“{d.reason}”</p>
            {d.status === "open" ? (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="Resolution note (correct the holder first if needed)"
                  value={note[d.id] ?? ""}
                  onChange={(e) => setNote((n) => ({ ...n, [d.id]: e.target.value }))}
                />
                <Button
                  disabled={(note[d.id] ?? "").trim().length < 5}
                  loading={pending === d.id}
                  onClick={() => exec(d.id, () => resolveKeyDisputeAction({ disputeId: d.id, resolutionNote: note[d.id] }))}
                >
                  Resolve
                </Button>
              </div>
            ) : (
              <p className="mt-2 text-xs text-ink-3" suppressHydrationWarning>
                Resolved {d.resolvedAt ? formatDateTime(new Date(d.resolvedAt)) : ""}: {d.resolutionNote}
              </p>
            )}
          </Card>
        </li>
      ))}
    </ul>
  );
}
