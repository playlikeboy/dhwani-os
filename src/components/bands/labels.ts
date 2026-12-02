import type { BadgeTone } from "@/components/ui/primitives";

export const BAND_ROLE_LABEL = { leader: "Leader", co_leader: "Co-leader", member: "Member" } as const;

export const BAND_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Awaiting approval", tone: "amber" },
  approved: { label: "Official band", tone: "lime" },
  rejected: { label: "Not approved", tone: "danger" },
  suspended: { label: "Suspended", tone: "coral" },
  archived: { label: "Archived", tone: "neutral" },
};

export const HISTORY_LABEL: Record<string, string> = {
  founded: "founded the band",
  joined: "joined",
  left: "left",
  removed: "was removed",
  role_changed: "changed role",
  leadership_transferred: "became leader",
};

export const ACCENTS = ["#c6f432", "#ff6b4a", "#7dd3fc", "#f0b429", "#c084fc", "#34d399", "#f472b6", "#fb923c"] as const;
