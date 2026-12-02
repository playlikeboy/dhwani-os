import { z } from "zod";

export const EVENT_TYPES = [
  "performance",
  "festival",
  "jam",
  "audition",
  "competition",
  "workshop",
  "rehearsal",
  "meeting",
] as const;
export const PARTICIPANT_ROLES = ["performer", "organizer", "volunteer", "crew"] as const;
export const RSVP_STATUSES = ["going", "interested", "cancelled"] as const;

const color = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #ff6b4a");

const eventBase = z.object({
  title: z.string().trim().min(3, "Give the event a title").max(120),
  type: z.enum(EVENT_TYPES),
  description: z.string().trim().min(1, "Describe the event").max(5000),
  venue: z.string().trim().min(2, "Where is it happening?").max(160),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  capacity: z.coerce.number().int().min(1).max(100000).nullish(),
  registrationOpen: z.boolean().default(true),
  accentColor: color.optional(),
});

export const createEventSchema = eventBase.refine((v) => v.endsAt > v.startsAt, {
  message: "The event must end after it starts",
  path: ["endsAt"],
});
export type CreateEventInput = z.input<typeof createEventSchema>;

export const updateEventSchema = eventBase.partial().extend({ eventId: z.uuid() });
export type UpdateEventInput = z.input<typeof updateEventSchema>;

export const rsvpSchema = z.object({ eventId: z.uuid(), status: z.enum(RSVP_STATUSES) });
export type RsvpInput = z.input<typeof rsvpSchema>;

export const addParticipantSchema = z
  .object({
    eventId: z.uuid(),
    userId: z.string().min(1).optional(),
    bandId: z.uuid().optional(),
    role: z.enum(PARTICIPANT_ROLES).default("performer"),
  })
  .refine((v) => Boolean(v.userId) !== Boolean(v.bandId), {
    message: "Pick either a member or a band",
    path: ["userId"],
  });
export type AddParticipantInput = z.input<typeof addParticipantSchema>;

export const listEventsSchema = z.object({
  scope: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  type: z.enum(EVENT_TYPES).optional(),
});
export type ListEventsInput = z.input<typeof listEventsSchema>;
