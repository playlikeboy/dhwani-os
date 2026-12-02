import type { BadgeTone } from "@/components/ui/primitives";

export type GearStatus = "working" | "damaged" | "under_repair" | "unknown";
export type Severity = "minor" | "partial" | "not_working" | "safety";
export type RepairStatus = "reported" | "acknowledged" | "in_progress" | "waiting_parts" | "repaired" | "verified" | "closed";

export const STATUS_META: Record<GearStatus, { label: string; short: string; hint: string; tone: BadgeTone; dot: string; ring: string; text: string }> = {
  working: { label: "Working", short: "OK", hint: "Checked and good to play", tone: "lime", dot: "bg-lime", ring: "ring-lime/40", text: "text-lime-text" },
  damaged: { label: "Damaged · do not use", short: "Damaged", hint: "Reported broken — leave it unplugged", tone: "danger", dot: "bg-danger", ring: "ring-danger/40", text: "text-danger" },
  under_repair: { label: "Under repair", short: "Repair", hint: "The repair team is on it", tone: "amber", dot: "bg-amber", ring: "ring-amber/40", text: "text-amber" },
  unknown: { label: "Not verified", short: "Unknown", hint: "Nobody has checked it recently", tone: "neutral", dot: "bg-ink-3", ring: "ring-ink-3/30", text: "text-ink-3" },
};
export const GEAR_STATUSES: GearStatus[] = ["working", "damaged", "under_repair", "unknown"];

export const SEVERITY_META: Record<Severity, { label: string; hint: string; tone: BadgeTone }> = {
  minor: { label: "Minor issue", hint: "Still usable — e.g. a loose knob", tone: "sage" },
  partial: { label: "Partially working", hint: "Some functions broken", tone: "amber" },
  not_working: { label: "Not working", hint: "Can't be used at all", tone: "coral" },
  safety: { label: "Safety concern", hint: "Shock, burning smell, sparks", tone: "danger" },
};
export const SEVERITIES: Severity[] = ["minor", "partial", "not_working", "safety"];

export const REPAIR_META: Record<RepairStatus, { label: string; tone: BadgeTone }> = {
  reported: { label: "Reported", tone: "coral" },
  acknowledged: { label: "Acknowledged", tone: "amber" },
  in_progress: { label: "Repair in progress", tone: "amber" },
  waiting_parts: { label: "Waiting for parts", tone: "amber" },
  repaired: { label: "Repaired · awaiting check", tone: "sage" },
  verified: { label: "Verified working", tone: "lime" },
  closed: { label: "Closed", tone: "neutral" },
};
/** The happy path, used to draw the progress stepper. */
export const REPAIR_PATH: RepairStatus[] = ["reported", "acknowledged", "in_progress", "repaired", "verified", "closed"];

/** Next manual steps offered to the repair team (verify has its own control). */
export const NEXT_STEPS: Record<RepairStatus, Array<"acknowledged" | "in_progress" | "waiting_parts" | "repaired" | "closed">> = {
  reported: ["acknowledged", "in_progress", "closed"],
  acknowledged: ["in_progress", "waiting_parts", "closed"],
  in_progress: ["waiting_parts", "repaired", "closed"],
  waiting_parts: ["in_progress", "repaired", "closed"],
  repaired: [],
  verified: ["closed"],
  closed: [],
};
export const STEP_VERB: Record<string, string> = {
  acknowledged: "Acknowledge",
  in_progress: "Start repair",
  waiting_parts: "Waiting for parts",
  repaired: "Mark repaired",
  closed: "Close",
};
