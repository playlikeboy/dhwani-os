"use client";
import * as React from "react";
import { CheckCircle2, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { setEquipmentStatusAction, updateRepairStatusAction, verifyRepairAction } from "@/server/actions/equipment";
import { useAction } from "@/components/events/use-action";
import { PhotoPicker } from "./photo-picker";
import { GEAR_STATUSES, NEXT_STEPS, REPAIR_META, STATUS_META, STEP_VERB, type GearStatus, type RepairStatus } from "./status";

type Step = "acknowledged" | "in_progress" | "waiting_parts" | "repaired" | "closed";
type Mode = { kind: "step"; to: Step } | { kind: "verify"; works: boolean } | null;

const PLACEHOLDER: Record<string, string> = {
  acknowledged: "Seen it — will check it this evening.",
  in_progress: "Taken to the repair shop near main gate.",
  waiting_parts: "Replacement jack ordered, arriving Friday.",
  repaired: "Jack replaced and resoldered.",
  closed: "Duplicate report / not actually broken.",
};

/** Repair-team controls for one report: next workflow step, or the separate verification. */
export function RepairControls({ reportId, status, compact }: { reportId: string; status: RepairStatus; compact?: boolean }) {
  const { exec, pending } = useAction();
  const [mode, setMode] = React.useState<Mode>(null);
  const [note, setNote] = React.useState("");
  const [photoIds, setPhotoIds] = React.useState<string[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const steps = NEXT_STEPS[status];
  const open = (m: Mode) => {
    setNote("");
    setPhotoIds([]);
    setMode(m);
  };
  const submit = async () => {
    if (!mode) return;
    const r =
      mode.kind === "step"
        ? await exec("go", () => updateRepairStatusAction({ reportId, toStatus: mode.to, note, photoIds }))
        : await exec("go", () => verifyRepairAction({ reportId, note, photoIds, works: mode.works }), {
            success: mode.works ? "Verified — marked working" : "Sent back to repair",
          });
    if (r.ok) setMode(null);
  };
  if (steps.length === 0 && status !== "repaired") return null;
  const size = compact ? "sm" : "md";
  return (
    <div className="flex flex-wrap gap-2">
      {status === "repaired" ? (
        <>
          <Button size={size} onClick={() => open({ kind: "verify", works: true })}>
            <ShieldCheck /> Verify working
          </Button>
          <Button size={size} variant="secondary" onClick={() => open({ kind: "verify", works: false })}>
            <RotateCcw /> Still broken
          </Button>
        </>
      ) : null}
      {steps.map((s, i) => (
        <Button key={s} size={size} variant={i === 0 && s !== "closed" ? "primary" : s === "closed" ? "ghost" : "secondary"} onClick={() => open({ kind: "step", to: s })}>
          {s === "repaired" ? <CheckCircle2 /> : null}
          {STEP_VERB[s]}
        </Button>
      ))}
      <Modal
        open={mode !== null}
        onOpenChange={(o) => !o && setMode(null)}
        title={
          mode?.kind === "verify"
            ? mode.works
              ? "Verify it works"
              : "Verification failed"
            : mode
              ? `${STEP_VERB[mode.to]} — ${REPAIR_META[mode.to].label}`
              : ""
        }
        description={
          mode?.kind === "verify"
            ? mode.works
              ? "Only verification turns the item green on the gear board. Describe how you tested it."
              : "The item goes back to “repair in progress”."
            : mode?.to === "repaired"
              ? "The item stays under repair until someone verifies it works."
              : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button onClick={submit} loading={pending === "go"} disabled={uploading || note.trim().length < 3} data-sound="off">
              Save update
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={mode?.kind === "verify" ? "How did you check it?" : "Update note"}>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={1000}
              autoFocus
              placeholder={mode?.kind === "verify" ? (mode.works ? "Played through it for 10 minutes at full volume." : "Still crackles on channel 2.") : PLACEHOLDER[mode?.to ?? ""]}
            />
          </Field>
          <Field label="Photo" optional>
            <PhotoPicker purpose="repair" max={3} onChange={setPhotoIds} onBusyChange={setUploading} label="Add photo" compact />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

/** Manual override of the public status with a reason (spot checks, retired gear…). */
export function SetStatusButton({ equipmentId, current }: { equipmentId: string; current: GearStatus }) {
  const { exec, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [status, setStatus] = React.useState<GearStatus>(current === "working" ? "unknown" : "working");
  const [reason, setReason] = React.useState("");
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <SlidersHorizontal /> Set status
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="sm"
        title="Set status"
        description="Recorded in the item's history with your name. Items with open damage reports can only turn green through verification."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending === "s"}
              disabled={reason.trim().length < 5}
              onClick={async () => {
                const r = await exec("s", () => setEquipmentStatusAction({ equipmentId, status, reason }));
                if (r.ok) setOpen(false);
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="New status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as GearStatus)}>
              {GEAR_STATUSES.filter((s) => s !== current).map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reason">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Spot-checked before the jam session — all good." />
          </Field>
        </div>
      </Modal>
    </>
  );
}
