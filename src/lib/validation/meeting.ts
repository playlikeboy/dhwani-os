import { z } from "zod";

export const MEETING_TYPES = ["general", "core_team", "band", "event_planning", "auditions", "announcement"] as const;
export const MEETING_AUDIENCES = ["all_active", "core_team", "band", "selected"] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];
export type MeetingAudience = (typeof MEETING_AUDIENCES)[number];

export const MEETING_TYPE_LABELS: Record<MeetingType, string> = {
  general: "General club meeting",
  core_team: "Core team meeting",
  band: "Band meeting",
  event_planning: "Event planning",
  auditions: "Auditions",
  announcement: "Important announcement",
};

export const MEETING_AUDIENCE_LABELS: Record<MeetingAudience, string> = {
  all_active: "All active members",
  core_team: "Core team",
  band: "A band",
  selected: "Selected members",
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const meetingWhenSchema = z.object({ date, startTime: hm, endTime: hm });

const attachmentUrl = z
  .string()
  .trim()
  .max(500)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || /^https:\/\/\S+$/i.test(v), "Attachment must be an https:// link");

export const meetingFieldsSchema = z.object({
  title: z.string().trim().min(3, "Give the meeting a title").max(120),
  description: optionalText(2000),
  type: z.enum(MEETING_TYPES),
  location: z.string().trim().min(2, "Where is it?").max(160),
  agenda: optionalText(4000),
  attachmentUrl,
});

export const createMeetingSchema = meetingFieldsSchema.extend({
  ...meetingWhenSchema.shape,
  audience: z.enum(MEETING_AUDIENCES).default("all_active"),
  bandId: z.uuid().optional().nullable(),
  participantIds: z.array(z.string().min(1)).max(500).default([]),
  /** Attendance required (sends critical notifications that bypass mute). */
  mandatory: z.boolean().default(false),
  publish: z.boolean().default(false),
});

export const updateMeetingSchema = meetingFieldsSchema.extend({
  meetingId: z.uuid(),
  /** Only honoured while the meeting is a draft. */
  audience: z.enum(MEETING_AUDIENCES).optional(),
  bandId: z.uuid().optional().nullable(),
  participantIds: z.array(z.string().min(1)).max(500).optional(),
  mandatory: z.boolean().optional(),
});

export const rescheduleMeetingSchema = meetingWhenSchema.extend({
  meetingId: z.uuid(),
  note: optionalText(300),
});

export const cancelMeetingSchema = z.object({
  meetingId: z.uuid(),
  reason: z.string().trim().min(3, "Tell members why").max(300),
});

export const meetingRsvpSchema = z.object({
  meetingId: z.uuid(),
  status: z.enum(["going", "not_going", "maybe"]),
});

export type CreateMeetingInput = z.input<typeof createMeetingSchema>;
