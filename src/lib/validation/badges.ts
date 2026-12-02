import { z } from "zod";
import { BADGE_ICONS, BADGE_TONES } from "@/lib/badges";

export const createBadgeSchema = z.object({
  name: z.string().trim().min(2, "Badge name must be at least 2 characters.").max(40, "Keep badge names under 40 characters."),
  description: z.string().trim().max(160).optional().or(z.literal("")),
  icon: z.enum(BADGE_ICONS).default("award"),
  tone: z.enum(BADGE_TONES).default("lime"),
  sortOrder: z.coerce.number().int().min(0).max(999).default(100),
});

export const updateBadgeSchema = createBadgeSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const assignBadgeSchema = z.object({
  userId: z.string().min(1),
  badgeId: z.uuid(),
  note: z.string().trim().max(60).optional().or(z.literal("")),
});
