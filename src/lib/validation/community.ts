import { z } from "zod";

/* ───────────── Announcements ───────────── */

export const createAnnouncementSchema = z
  .object({
    title: z.string().trim().min(3, "Add a title").max(140),
    body: z.string().trim().min(1, "Write the announcement").max(5000),
    scope: z.enum(["club", "band"]).default("club"),
    bandId: z.uuid().nullish(),
    priority: z.enum(["normal", "important", "urgent"]).default("normal"),
    pinned: z.boolean().default(false),
    /** Club scope only: who receives it. Band scope always targets the band. */
    audience: z.enum(["all_active", "core_team"]).default("all_active"),
    /** When it goes live (and alerts go out). Defaults to now. */
    startsAt: z.coerce.date().nullish(),
    /** After this it leaves dashboards (stays in history). */
    expiresAt: z.coerce.date().nullish(),
    requiresAck: z.boolean().default(false),
    /** Also email recipients. Urgent announcements are always emailed. */
    sendEmail: z.boolean().default(false),
  })
  .refine((v) => (v.scope === "band" ? Boolean(v.bandId) : !v.bandId), {
    message: "Band announcements need a band; club announcements must not have one",
    path: ["bandId"],
  })
  .refine((v) => !v.expiresAt || v.expiresAt.getTime() > (v.startsAt ?? new Date()).getTime(), {
    message: "Expiry must be after the start time",
    path: ["expiresAt"],
  });
export type CreateAnnouncementInput = z.input<typeof createAnnouncementSchema>;

export const updateAnnouncementSchema = z.object({
  announcementId: z.uuid(),
  title: z.string().trim().min(3).max(140).optional(),
  body: z.string().trim().min(1).max(5000).optional(),
  priority: z.enum(["normal", "important", "urgent"]).optional(),
  pinned: z.boolean().optional(),
  expiresAt: z.coerce.date().nullish(),
  requiresAck: z.boolean().optional(),
});
export type UpdateAnnouncementInput = z.input<typeof updateAnnouncementSchema>;

/* ───────────── Notifications ───────────── */

export const notificationPreferencesSchema = z
  .object({
    bookings: z.boolean(),
    bands: z.boolean(),
    events: z.boolean(),
    announcements: z.boolean(),
    reminders: z.boolean(),
    keys: z.boolean(),
    equipment: z.boolean(),
    meetings: z.boolean(),
    push: z.boolean(),
    email: z.boolean(),
  })
  .partial();
export type NotificationPreferencesInput = z.input<typeof notificationPreferencesSchema>;

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .url()
    .max(2000)
    .refine((u) => u.startsWith("https://"), "Push endpoint must be https"),
  keys: z.object({ p256dh: z.string().min(1).max(500), auth: z.string().min(1).max(500) }),
});
export type PushSubscriptionInput = z.input<typeof pushSubscriptionSchema>;

/* ───────────── Equipment ───────────── */

export const EQUIPMENT_CATEGORIES = [
  "guitar",
  "bass",
  "drums",
  "keyboard",
  "microphone",
  "audio_interface",
  "speaker",
  "amplifier",
  "cable",
  "instrument_cable",
  "adapter",
  "connector",
  "stand",
  "accessory",
  "other",
] as const;
export const EQUIPMENT_CONDITIONS = ["new", "good", "fair", "needs_repair", "out_of_service"] as const;
export const EQUIPMENT_REQUEST_STATUSES = ["pending", "approved", "rejected", "issued", "returned", "cancelled"] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const optionalHttpsUrl = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https:\/\//.test(v) || v.startsWith("/"), "Image must be an https URL");

const equipmentBase = z.object({
  name: z.string().trim().min(2, "Name the item").max(120),
  category: z.enum(EQUIPMENT_CATEGORIES),
  brand: optionalText(80),
  imageUrl: optionalHttpsUrl,
  quantity: z.coerce.number().int().min(0).max(10000).default(1),
  condition: z.enum(EQUIPMENT_CONDITIONS).default("good"),
  storageLocation: optionalText(160),
  notes: optionalText(2000),
});

export const createEquipmentSchema = equipmentBase;
export type CreateEquipmentInput = z.input<typeof createEquipmentSchema>;

export const updateEquipmentSchema = equipmentBase.partial().extend({ equipmentId: z.uuid() });
export type UpdateEquipmentInput = z.input<typeof updateEquipmentSchema>;

export const maintenanceSchema = z.object({
  equipmentId: z.uuid(),
  description: z.string().trim().min(3, "Describe what was done").max(2000),
  conditionAfter: z.enum(EQUIPMENT_CONDITIONS).nullish(),
});
export type MaintenanceInput = z.input<typeof maintenanceSchema>;

export const equipmentRequestSchema = z.object({
  equipmentId: z.uuid(),
  quantity: z.coerce.number().int().min(1).max(1000).default(1),
  bookingId: z.uuid().nullish(),
  note: optionalText(500),
});
export type EquipmentRequestInput = z.input<typeof equipmentRequestSchema>;

export const decideEquipmentRequestSchema = z.object({
  requestId: z.uuid(),
  decision: z.enum(["approve", "reject"]),
});
