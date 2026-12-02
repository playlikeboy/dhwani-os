"use client";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { cancelEquipmentRequestAction } from "@/server/actions/equipment";
import { formatDateTime } from "@/lib/time";
import { useAction } from "@/components/events/use-action";
import { GearArt } from "./gear-art";
import { REQUEST_STATUS_TONE } from "./labels";

export type RequestView = {
  id: string;
  equipmentName: string;
  equipmentCategory: string;
  quantity: number;
  status: string;
  bookingTitle: string | null;
  bookingStartsAt: string | null;
  createdAt: string;
};

export function MyRequests({ requests }: { requests: RequestView[] }) {
  const { exec, pending } = useAction();
  if (requests.length === 0) return <p className="text-sm text-ink-3">No gear requests yet.</p>;
  return (
    <ul className="space-y-2">
      {requests.map((r) => (
        <li key={r.id} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-lime-text">
            <GearArt category={r.equipmentCategory} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {r.quantity > 1 ? `${r.quantity}× ` : ""}
              {r.equipmentName}
            </p>
            <p className="truncate text-xs text-ink-3">
              {r.bookingTitle && r.bookingStartsAt
                ? `${r.bookingTitle} · ${formatDateTime(new Date(r.bookingStartsAt))}`
                : `Requested ${formatDateTime(new Date(r.createdAt))}`}
            </p>
          </div>
          <Badge tone={REQUEST_STATUS_TONE[r.status] ?? "neutral"} className="capitalize">
            {r.status}
          </Badge>
          {r.status === "pending" ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Cancel request"
              loading={pending === r.id}
              onClick={() => exec(r.id, () => cancelEquipmentRequestAction(r.id))}
            >
              <X />
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
