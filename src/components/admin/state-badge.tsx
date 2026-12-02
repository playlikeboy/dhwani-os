import { Badge, type BadgeTone } from "@/components/ui/primitives";

const MAP: Record<string, { tone: BadgeTone; label: string }> = {
  onboarding: { tone: "neutral", label: "Onboarding" },
  pending: { tone: "amber", label: "Pending" },
  active: { tone: "lime", label: "Active" },
  suspended: { tone: "danger", label: "Suspended" },
  rejected: { tone: "neutral", label: "Rejected" },
  removed: { tone: "outline", label: "Removed" },
  approved: { tone: "lime", label: "Approved" },
  archived: { tone: "outline", label: "Archived" },
};

export function StateBadge({ state }: { state: string }) {
  const m = MAP[state] ?? { tone: "neutral" as BadgeTone, label: state };
  return (
    <Badge tone={m.tone} dot>
      {m.label}
    </Badge>
  );
}
