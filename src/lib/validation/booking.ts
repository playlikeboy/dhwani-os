import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const BOOKING_TYPES = ["individual", "band"] as const;
export const BOOKING_STATUSES = ["pending", "confirmed", "cancelled", "declined", "completed", "no_show"] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: "Pending approval",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  declined: "Declined",
  completed: "Completed",
  no_show: "No-show",
};

/** `startsAt` / `endsAt` are real instants (ISO strings with offset, or Dates). */
export const createBookingSchema = z
  .object({
    roomId: z.uuid().optional(),
    title: z.string().trim().min(2, "Give the session a title").max(80),
    type: z.enum(BOOKING_TYPES),
    bandId: z.uuid().optional().nullable(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    purpose: z.string().trim().min(1).max(60).default("Practice"),
    notes: optionalText(500),
    requestedEquipment: optionalText(300),
    participantIds: z.array(z.string().min(1).max(64)).max(100).default([]),
    /** Admin only: book for another member. */
    onBehalfOf: z.string().min(1).max(64).optional(),
    /** Admin only: skip limits / notice / advance window (never overlap rules). */
    override: z.boolean().optional().default(false),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "End time must be after start time" })
  .refine((v) => (v.type === "band" ? Boolean(v.bandId) : true), { path: ["bandId"], message: "Choose a band" });
export type CreateBookingInput = z.input<typeof createBookingSchema>;

export const modifyBookingSchema = z
  .object({
    title: z.string().trim().min(2).max(80).optional(),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
    purpose: z.string().trim().min(1).max(60).optional(),
    notes: optionalText(500),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined && x !== null) || v.notes === null, {
    message: "Nothing to change",
  });
export type ModifyBookingInput = z.input<typeof modifyBookingSchema>;

export const reasonSchema = z
  .string()
  .trim()
  .max(300)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const weeklyWindowSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((w) => w.startMinute < w.endMinute, { message: "A window must end after it starts" });
export const weeklyWindowsSchema = z.array(weeklyWindowSchema).max(42);

export const roomPatchSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: optionalText(300).optional(),
  location: optionalText(120).optional(),
  capacity: z.number().int().min(1).max(200).optional(),
  isActive: z.boolean().optional(),
});

export const roomBlockSchema = z
  .object({
    roomId: z.uuid().optional(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    reason: z.string().trim().min(2, "Give a reason").max(200),
    /** Cancel live bookings that overlap the block instead of rejecting it. */
    cancelConflicts: z.boolean().optional().default(false),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "End must be after start" });
export type RoomBlockInput = z.input<typeof roomBlockSchema>;

export const OPEN_OVERRIDE_KINDS = ["holiday", "vacation", "event", "special"] as const;
export type OpenOverrideKind = (typeof OPEN_OVERRIDE_KINDS)[number];

export const openOverrideSchema = z
  .object({
    roomId: z.uuid().optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a start date"),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick an end date"),
    kind: z.enum(OPEN_OVERRIDE_KINDS).default("holiday"),
    title: z.string().trim().min(2, "Give it a short label (e.g. Holiday or BITOTSAV)").max(100),
    startMinute: z.coerce.number().int().min(0).max(1439).default(0),
    endMinute: z.coerce.number().int().min(1).max(1440).default(1440),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "End date must be on or after start date" })
  .refine((v) => v.endMinute > v.startMinute, { path: ["endMinute"], message: "End time must be after start time" });

export const adminBookingFilterSchema = z.object({
  status: z.enum(BOOKING_STATUSES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  q: z.string().trim().max(80).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).default(0),
});
