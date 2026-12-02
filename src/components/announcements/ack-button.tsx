"use client";
import { Check, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/events/use-action";
import { acknowledgeAnnouncementAction } from "@/server/actions/announcements";

export function AckButton({ id, acknowledged }: { id: string; acknowledged: boolean }) {
  const { exec, pending } = useAction();
  if (acknowledged)
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-lime-text">
        <CheckCheck className="size-4" /> Acknowledged
      </span>
    );
  return (
    <Button size="sm" variant="ink" loading={pending === id} onClick={() => exec(id, () => acknowledgeAnnouncementAction(id))}>
      <Check /> Got it
    </Button>
  );
}
