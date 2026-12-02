"use client";
import * as React from "react";
import { ArrowRightLeft, Check, Flag, Hand } from "lucide-react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/primitives";
import { MemberPicker, type PickedMember } from "@/components/bookings/member-picker";
import { useAdminAction } from "@/components/admin/use-admin-action";
import { SuccessBurst } from "@/components/music/art";
import { haptic } from "@/lib/sound";
import { formatDateTime } from "@/lib/time";
import {
  claimKeysAction,
  confirmHandoverAction,
  disputeHandoverAction,
  transferKeysAction,
} from "@/server/actions/keys";
import type { KeyPerson } from "@/server/services/keys";
import { KeyGlyph } from "./key-visuals";
import { markMeaningfulMoment } from "@/components/notifications/push-prompt";

type KeyRef = { id: string; name: string; version: number; holder: KeyPerson | null };

function Celebrate({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <motion.div
      className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center"
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 1, 0] }}
      transition={{ duration: 1.4, times: [0, 0.1, 0.7, 1] }}
    >
      <SuccessBurst className="size-56 text-lime" />
    </motion.div>
  );
}

/** "I have the keys" — confirm before replacing the current holder. */
export function ClaimKeysButton({ k, me, className, size = "lg" }: { k: KeyRef; me: string; className?: string; size?: "md" | "lg" }) {
  const [open, setOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [burst, setBurst] = React.useState(false);
  const { exec, pending } = useAdminAction();
  const isMine = k.holder?.id === me;
  return (
    <>
      <Celebrate show={burst} />
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="You have the keys?"
        description={
          k.holder
            ? `This records that the ${k.name.toLowerCase()} moved from ${k.holder.name} to you, right now. ${k.holder.name} will be notified.`
            : `This records that the ${k.name.toLowerCase()} are with you from now on.`
        }
        trigger={
          <Button size={size} className={className} disabled={isMine} data-sound="strum">
            <Hand /> {isMine ? "Keys are with you" : "I have the keys"}
          </Button>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending === "claim"}
              onClick={async () => {
                const r = await exec("claim", () => claimKeysAction({ keyId: k.id, note: note || undefined, expectedVersion: k.version }), {
                  sound: "book",
                });
                if (r.ok) {
                  haptic([10, 40, 18]);
                  markMeaningfulMoment();
                  setOpen(false);
                  setNote("");
                  setBurst(true);
                  setTimeout(() => setBurst(false), 1500);
                }
              }}
            >
              <Check /> Yes, I have them
            </Button>
          </>
        }
      >
        <Field label="Note (optional)" hint="e.g. “Picked up from the guard desk”">
          <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Modal>
    </>
  );
}

/** Record a handover to another member: search → pick → note → confirm. */
export function TransferKeysButton({ k, me, className, size = "lg" }: { k: KeyRef; me: string; className?: string; size?: "md" | "lg" }) {
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<"pick" | "confirm">("pick");
  const [to, setTo] = React.useState<PickedMember[]>([]);
  const [note, setNote] = React.useState("");
  const { exec, pending } = useAdminAction();
  const recipient = to[0];
  const reset = () => {
    setStep("pick");
    setTo([]);
    setNote("");
  };
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
      title={step === "pick" ? "Transfer keys" : "Confirm handover"}
      description={
        step === "pick"
          ? "Who is receiving the keys? They'll be asked to confirm."
          : "Check the details. This is recorded permanently with your name as the recorder."
      }
      trigger={
        <Button size={size} variant="outline" className={className} data-sound="tap">
          <ArrowRightLeft /> Transfer keys
        </Button>
      }
      footer={
        step === "pick" ? (
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!recipient} onClick={() => setStep("confirm")}>
              Continue
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setStep("pick")}>
              Back
            </Button>
            <Button
              loading={pending === "transfer"}
              onClick={async () => {
                if (!recipient) return;
                const r = await exec(
                  "transfer",
                  () =>
                    transferKeysAction({ keyId: k.id, toUserId: recipient.userId, note: note || undefined, expectedVersion: k.version }),
                  { sound: "book" },
                );
                if (r.ok) {
                  haptic([10, 40, 18]);
                  setOpen(false);
                  reset();
                }
              }}
            >
              <Check /> Confirm handover
            </Button>
          </>
        )
      }
    >
      {step === "pick" ? (
        <div className="space-y-4">
          <Field label="Receiving member">
            <MemberPicker value={to} onChange={setTo} single max={1} placeholder="Search members by name…" />
          </Field>
          <Field label="Note (optional)" hint="Where / how the keys were handed over">
            <Textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      ) : recipient ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2/60 p-4">
            <PersonPill person={k.holder} fallback="No holder on record" />
            <motion.span
              initial={{ x: -6, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-lime text-lime-ink"
            >
              <KeyGlyph className="size-5" />
            </motion.span>
            <PersonPill person={{ id: recipient.userId, name: recipient.displayName, image: recipient.image }} align="end" />
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-ink-3">Key</dt>
            <dd>{k.name}</dd>
            <dt className="text-ink-3">Recorded by</dt>
            <dd>{recipient.userId === me ? "You (self-assignment)" : "You"}</dd>
            <dt className="text-ink-3">Time</dt>
            <dd suppressHydrationWarning>{formatDateTime(new Date())}</dd>
            {note ? (
              <>
                <dt className="text-ink-3">Note</dt>
                <dd className="break-words">{note}</dd>
              </>
            ) : null}
          </dl>
          <p className="text-xs text-ink-3">
            It shows as <b className="text-amber">Awaiting confirmation</b> until {recipient.displayName} confirms.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}

function PersonPill({ person, fallback, align }: { person: KeyPerson | null; fallback?: string; align?: "end" }) {
  return (
    <div className={align === "end" ? "flex min-w-0 flex-col items-end text-right" : "flex min-w-0 flex-col"}>
      {person ? <Avatar name={person.name} src={person.image} size="md" /> : <span className="size-10 rounded-full border border-dashed border-line-strong" />}
      <span className="mt-1.5 max-w-[7.5rem] truncate text-sm font-semibold">{person?.name ?? fallback}</span>
      <span className="label-mono !text-[9px]">{align === "end" ? "receives" : "hands over"}</span>
    </div>
  );
}

export type PendingHandover = {
  movementId: string;
  keyName: string;
  from: KeyPerson | null;
  recordedBy: KeyPerson;
  note: string | null;
  occurredAt: Date;
};

/** Recipient's confirm / dispute card. */
export function PendingConfirmationCard({ p }: { p: PendingHandover }) {
  const { exec, pending } = useAdminAction();
  const [disputeOpen, setDisputeOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  return (
    <motion.div
      id="confirm"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative overflow-hidden rounded-3xl border border-amber/50 bg-amber/10 p-5"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber/20 text-amber">
          <KeyGlyph className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-mono !text-amber">Action needed</p>
          <h3 className="font-display text-lg font-bold leading-tight">Did you receive the {p.keyName.toLowerCase()}?</h3>
          <p className="mt-1 text-sm text-ink-2">
            {p.from && p.from.id === p.recordedBy.id ? (
              <>
                <b>{p.recordedBy.name}</b> recorded handing the keys to you on{" "}
              </>
            ) : (
              <>
                <b>{p.recordedBy.name}</b> recorded a handover {p.from ? <>from <b>{p.from.name}</b> </> : null}to you on{" "}
              </>
            )}
            <span suppressHydrationWarning>{formatDateTime(new Date(p.occurredAt))}</span>.
          </p>
          {p.note ? <p className="mt-2 rounded-xl bg-bg/60 px-3 py-2 text-sm italic text-ink-2">“{p.note}”</p> : null}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          loading={pending === "confirm"}
          onClick={() => exec("confirm", () => confirmHandoverAction({ movementId: p.movementId }), { sound: "success" })}
          data-sound="strum"
        >
          <Check /> Yes, I have them
        </Button>
        <Modal
          open={disputeOpen}
          onOpenChange={setDisputeOpen}
          title="Dispute this handover"
          description="Tell the key managers what actually happened. The original record stays in history."
          trigger={
            <Button variant="danger">
              <Flag /> That's not right
            </Button>
          }
          footer={
            <Button
              variant="coral"
              disabled={reason.trim().length < 5}
              loading={pending === "dispute"}
              onClick={async () => {
                const r = await exec("dispute", () => disputeHandoverAction({ movementId: p.movementId, reason }));
                if (r.ok) setDisputeOpen(false);
              }}
            >
              Send dispute
            </Button>
          }
        >
          <Field label="What happened?">
            <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. I never received them — they're still with Rahul" />
          </Field>
        </Modal>
      </div>
    </motion.div>
  );
}
