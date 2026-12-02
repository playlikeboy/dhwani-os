import { z } from "zod";
import { ALL_PERMISSIONS, type Permission } from "../permissions";

const reason = z.string().trim().min(3, "Give a short reason (at least 3 characters).").max(500);

export const reasonSchema = z.object({ reason });
export const optionalReasonSchema = z.object({ reason: z.string().trim().max(500).optional().default("") });

/** Timed restriction: `days` or an explicit `endsAt`; neither = indefinite. */
export const restrictionSchema = z
  .object({
    reason,
    days: z.coerce.number().int().min(1, "Duration must be at least 1 day.").max(365).optional(),
    endsAt: z.coerce.date().optional(),
  })
  .refine((v) => !(v.days && v.endsAt), "Give either a number of days or an end date, not both.");
export type RestrictionInput = z.input<typeof restrictionSchema>;

export const CLUB_ROLES = ["super_admin", "admin", "moderator", "member"] as const;
export const roleSchema = z.object({ role: z.enum(CLUB_ROLES) });

export const permissionKeySchema = z.custom<Permission>(
  (v) => typeof v === "string" && (ALL_PERMISSIONS as string[]).includes(v),
  "Unknown permission.",
);

export const memberPermissionSchema = z.object({
  permission: permissionKeySchema,
  mode: z.enum(["grant", "revoke", "inherit"]),
});

export const rolePermissionSchema = z.object({
  role: z.enum(CLUB_ROLES),
  permission: permissionKeySchema,
  enabled: z.boolean(),
});

export const MEMBER_FILTERS = ["pending", "active", "suspended", "room_banned", "rejected", "removed", "admins"] as const;
export type MemberFilter = (typeof MEMBER_FILTERS)[number];

export const memberListSchema = z.object({
  status: z.enum(MEMBER_FILTERS).optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export const auditListSchema = z.object({
  entityType: z.string().trim().max(40).optional(),
  entityId: z.string().trim().max(80).optional(),
  actorId: z.string().trim().max(80).optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
