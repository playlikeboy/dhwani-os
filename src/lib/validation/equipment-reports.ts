import { z } from "zod";
import { EQUIPMENT_CATEGORIES } from "./community";

export const REPORT_SEVERITIES = ["minor", "partial", "not_working", "safety"] as const;
export const REPAIR_STATUSES = ["reported", "acknowledged", "in_progress", "waiting_parts", "repaired", "verified", "closed"] as const;
export const EQUIPMENT_STATUSES = ["working", "damaged", "under_repair", "unknown"] as const;

const uuid = z.uuid("Invalid id");
const photos = z.array(uuid).max(6, "Attach at most 6 photos").default([]);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const reportIssueSchema = z
  .object({
    equipmentId: uuid.optional().nullable(),
    unlistedName: optionalText(80),
    description: z.string().trim().min(5, "Describe what's wrong (at least a few words)").max(2000),
    severity: z.enum(REPORT_SEVERITIES),
    location: optionalText(120),
    photoIds: photos,
  })
  .refine((v) => Boolean(v.equipmentId) !== Boolean(v.unlistedName), {
    message: "Pick an item from the list, or name the item if it isn't listed",
    path: ["equipmentId"],
  });

/** Statuses a repair team member may move a report to directly (verified has its own step). */
export const MANUAL_REPAIR_STATUSES = ["acknowledged", "in_progress", "waiting_parts", "repaired", "closed"] as const;

export const repairUpdateSchema = z.object({
  reportId: uuid,
  toStatus: z.enum(MANUAL_REPAIR_STATUSES),
  note: z.string().trim().min(3, "Add a short note about this update").max(1000),
  photoIds: photos,
});

export const verifyWorkingSchema = z.object({
  reportId: uuid,
  note: z.string().trim().min(3, "Say how you checked it").max(1000),
  photoIds: photos,
  /** false = tested and still broken → back to in progress */
  works: z.boolean().default(true),
});

export const linkReportSchema = z.object({ reportId: uuid, equipmentId: uuid });

export const createFromReportSchema = z.object({
  reportId: uuid,
  name: z.string().trim().min(2).max(80),
  category: z.enum(EQUIPMENT_CATEGORIES),
  brand: optionalText(80),
  storageLocation: optionalText(120),
});

export const setStatusSchema = z.object({
  equipmentId: uuid,
  status: z.enum(EQUIPMENT_STATUSES),
  reason: z.string().trim().min(5, "Give a reason for the status change").max(500),
});

export const setImageSchema = z.object({ equipmentId: uuid, uploadId: uuid.nullable() });
