"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { cancelBookingAction, decideBookingAction } from "@/server/actions/bookings";
import { play } from "@/lib/sound";
import { BookingForm, type BookingFormContext } from "./booking-form";
import { BookingSuccess, type BookedSummary } from "./booking-success";

export function AdminRowActions({ id, status, ended }: { id: string; status: string; ended: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const exec = async (key: string, fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) {
      play("error");
      toast.error(res.error ?? "Failed");
      return false;
    }
    play("success");
    if (res.message) toast.success(res.message);
    router.refresh();
    return true;
  };
  return (
    <div className="flex items-center gap-1">
      {status === "pending" ? (
        <>
          <Button size="sm" loading={busy === "a"} onClick={() => void exec("a", () => decideBookingAction(id, "approve"))} aria-label="Approve">
            <ThumbsUp />
            <span className="hidden sm:inline">Approve</span>
          </Button>
          <ConfirmDialog
            trigger={
              <Button size="icon-sm" variant="danger" aria-label="Decline">
                <ThumbsDown />
              </Button>
            }
            title="Decline this request?"
            confirmLabel="Decline"
            tone="danger"
            reason={{ label: "Reason for the member", required: true }}
            onConfirm={(r) => exec("d", () => decideBookingAction(id, "decline", r))}
          />
        </>
      ) : null}
      {(status === "pending" || status === "confirmed") && !ended ? (
        <ConfirmDialog
          trigger={
            <Button size="icon-sm" variant="ghost" aria-label="Cancel booking">
              <X />
            </Button>
          }
          title="Cancel this booking?"
          description="The member and all participants are notified."
          confirmLabel="Cancel booking"
          tone="danger"
          reason={{ label: "Reason", required: true, placeholder: "Room maintenance, policy, duplicate…" }}
          onConfirm={(r) => exec("c", () => cancelBookingAction(id, r))}
        />
      ) : null}
    </div>
  );
}

export function CreateOnBehalf({ ctx, adminName }: { ctx: BookingFormContext; adminName: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [done, setDone] = React.useState<BookedSummary | null>(null);
  return (
    <>
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="lg"
        title="Book on behalf of a member"
        description="The booking is created in their name and logged in the audit trail."
        trigger={
          <Button data-sound="strum">
            <Plus /> Book for a member
          </Button>
        }
      >
        <div className="pb-4">
          <BookingForm
            ctx={ctx}
            userName={adminName}
            admin
            compact
            onBooked={(b) => {
              setOpen(false);
              setDone(b);
              router.refresh();
            }}
          />
        </div>
      </Modal>
      {done ? <BookingSuccess booking={done} onAnother={() => setDone(null)} /> : null}
    </>
  );
}
