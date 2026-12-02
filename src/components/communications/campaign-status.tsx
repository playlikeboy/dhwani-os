import { Badge, type BadgeTone } from "@/components/ui/primitives";

const MAP: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "amber" },
  sending: { label: "Sending", tone: "lime" },
  sent: { label: "Sent", tone: "solid" },
  partially_failed: { label: "Partly failed", tone: "coral" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "outline" },
  queued: { label: "Queued", tone: "neutral" },
  skipped: { label: "Not sent", tone: "danger" },
};

export function CampaignStatusBadge({ status }: { status: string | null }) {
  const m = MAP[status ?? "draft"] ?? { label: status ?? "—", tone: "neutral" as const };
  return (
    <Badge tone={m.tone} dot={status === "sending"}>
      {m.label}
    </Badge>
  );
}
