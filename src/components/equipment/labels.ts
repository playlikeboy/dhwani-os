import { EQUIPMENT_CATEGORY_LABELS } from "@/lib/constants";
import type { BadgeTone } from "@/components/ui/primitives";

export { EQUIPMENT_CATEGORY_LABELS };
export type EquipmentCategory = keyof typeof EQUIPMENT_CATEGORY_LABELS;
export const EQUIPMENT_CATEGORIES = Object.keys(EQUIPMENT_CATEGORY_LABELS) as EquipmentCategory[];

export const CONDITION_LABEL = {
  new: "New",
  good: "Good",
  fair: "Fair",
  needs_repair: "Needs repair",
  out_of_service: "Out of service",
} as const;
export type Condition = keyof typeof CONDITION_LABEL;
export const CONDITIONS = Object.keys(CONDITION_LABEL) as Condition[];

export const CONDITION_TONE: Record<Condition, BadgeTone> = {
  new: "solid",
  good: "lime",
  fair: "sage",
  needs_repair: "amber",
  out_of_service: "danger",
};

export const REQUEST_STATUS_TONE: Record<string, BadgeTone> = {
  pending: "amber",
  approved: "lime",
  issued: "solid",
  returned: "sage",
  rejected: "danger",
  cancelled: "neutral",
};
