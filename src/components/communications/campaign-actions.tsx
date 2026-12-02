"use client";
import Link from "next/link";
import { Ban, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { useAction } from "@/components/events/use-action";
import { cancelCampaignAction, retryFailedAction } from "@/server/actions/communications";

export function CampaignActions({ id, status, failed }: { id: string; status: string; failed: number }) {
  const { exec, pending } = useAction();
  return (
    <div className="flex flex-wrap gap-2">
      {status === "draft" || status === "scheduled" ? (
        <>
          <Button asChild variant="secondary" size="sm">
            <Link href={`/admin/communications?edit=${id}`}>
              <Pencil /> Edit
            </Link>
          </Button>
          <ConfirmDialog
            trigger={
              <Button variant="ghost" size="sm" className="text-danger">
                <Ban /> Cancel
              </Button>
            }
            title={status === "scheduled" ? "Cancel the scheduled send?" : "Discard this draft?"}
            description="Nothing will be emailed. The record stays in history."
            confirmLabel="Cancel campaign"
            tone="danger"
            onConfirm={async () => (await exec("cancel", () => cancelCampaignAction(id))).ok}
          />
        </>
      ) : null}
      {failed > 0 && status !== "sending" ? (
        <ConfirmDialog
          trigger={
            <Button variant="coral" size="sm" loading={pending === "retry"}>
              <RotateCcw /> Retry {failed} failed
            </Button>
          }
          title={`Retry ${failed} failed deliveries?`}
          description="Only people whose email failed are retried. Anyone who already received it won't get a duplicate."
          confirmLabel="Retry"
          onConfirm={async () => (await exec("retry", () => retryFailedAction(id))).ok}
        />
      ) : null}
    </div>
  );
}
