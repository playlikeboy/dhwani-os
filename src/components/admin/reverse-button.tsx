"use client";
import { Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { reverseModerationAction_ } from "@/server/actions/admin-members";
import { useAdminAction } from "./use-admin-action";

export function ReverseButton({ actionId, label }: { actionId: string; label: string }) {
  const { exec } = useAdminAction();
  return (
    <ConfirmDialog
      title={`Reverse: ${label}?`}
      description="The restriction ends immediately. The original record stays in the history."
      confirmLabel="Reverse"
      reason={{ label: "Note (optional)" }}
      onConfirm={async (r) => (await exec("reverse", () => reverseModerationAction_(actionId, r))).ok}
      trigger={
        <Button variant="outline" size="sm">
          <Undo2 /> Reverse
        </Button>
      }
    />
  );
}
