"use client";
import * as React from "react";
import { Check, DoorOpen, Hand, Undo2, UserPlus, X } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { MUSICAL_ROLES, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import {
  leaveBandAction,
  requestToJoinAction,
  respondToInvitationAction,
  withdrawJoinRequestAction,
} from "@/server/actions/bands";
import { useBandAction } from "./use-action";

export function RequestJoinButton({
  bandId,
  bandName,
  openRoles = [],
  size = "md",
  variant = "primary",
  className,
}: {
  bandId: string;
  bandName: string;
  openRoles?: MusicalRole[];
  size?: ButtonProps["size"];
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [role, setRole] = React.useState<string>(openRoles[0] ?? "");
  const [message, setMessage] = React.useState("");
  const { exec, pending } = useBandAction();
  const roles = openRoles.length ? [...openRoles, ...MUSICAL_ROLES.filter((r) => !openRoles.includes(r))] : MUSICAL_ROLES;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={`Jam with ${bandName}`}
      description="The band leader gets your request and can accept it right away."
      trigger={
        <Button size={size} variant={variant} className={className} data-sound="strum">
          <Hand /> Request to join
        </Button>
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            loading={pending === "req"}
            data-sound="off"
            onClick={async () => {
              const data = await exec(
                "req",
                () => requestToJoinAction(bandId, { desiredRole: role || null, message: message || null }),
                { success: (d) => (d.outcome === "joined" ? `You’re in ${bandName}! 🎸` : "Request sent — fingers crossed 🤞") },
              );
              if (data) setOpen(false);
            }}
          >
            Send request
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="I’d play" optional>
          <Select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Anything the band needs</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
                {openRoles.includes(r) ? " · open spot" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Message" optional hint="Influences, a song you’d love to cover, your availability…">
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={400} />
        </Field>
      </div>
    </Modal>
  );
}

export function WithdrawRequestButton({ requestId, size = "sm" }: { requestId: string; size?: ButtonProps["size"] }) {
  const { exec, pending } = useBandAction();
  return (
    <Button
      size={size}
      variant="outline"
      loading={pending === "w"}
      onClick={() => exec("w", () => withdrawJoinRequestAction(requestId), { sound: "close" })}
    >
      <Undo2 /> Withdraw request
    </Button>
  );
}

export function InvitationButtons({
  invitationId,
  bandName,
  size = "sm",
}: {
  invitationId: string;
  bandName: string;
  size?: ButtonProps["size"];
}) {
  const { exec, pending } = useBandAction();
  return (
    <div className="flex gap-2">
      <Button
        size={size}
        loading={pending === "a"}
        data-sound="off"
        onClick={() =>
          exec("a", () => respondToInvitationAction(invitationId, "accept"), { success: `Welcome to ${bandName}! 🎶` })
        }
      >
        <Check /> Accept
      </Button>
      <Button
        size={size}
        variant="secondary"
        loading={pending === "r"}
        onClick={() =>
          exec("r", () => respondToInvitationAction(invitationId, "reject"), { success: "Invitation declined", sound: "close" })
        }
      >
        <X /> Decline
      </Button>
    </div>
  );
}

export function LeaveBandButton({ bandId, bandName }: { bandId: string; bandName: string }) {
  const { exec } = useBandAction();
  return (
    <ConfirmDialog
      title={`Leave ${bandName}?`}
      description="Your past sessions and bookings stay in the band’s history. You can request to rejoin later."
      confirmLabel="Leave band"
      tone="danger"
      trigger={
        <Button variant="danger">
          <DoorOpen /> Leave band
        </Button>
      }
      onConfirm={async () => Boolean(await exec("leave", () => leaveBandAction(bandId), { sound: "close" }))}
    />
  );
}

export function InviteBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-coral/15 px-2.5 py-0.5 text-xs font-medium text-coral">
      <UserPlus className="size-3" /> Invited you
    </span>
  );
}
