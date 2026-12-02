import { EVENT_TYPE_LABELS } from "@/lib/constants";

export const EVENT_TYPES = Object.keys(EVENT_TYPE_LABELS) as Array<keyof typeof EVENT_TYPE_LABELS>;
export type EventTypeKey = keyof typeof EVENT_TYPE_LABELS;
export { EVENT_TYPE_LABELS };

export const EVENT_TYPE_EMOJILESS_TAG: Record<EventTypeKey, string> = {
  performance: "LIVE",
  festival: "FEST",
  jam: "JAM",
  audition: "AUDITION",
  competition: "COMPETITION",
  workshop: "WORKSHOP",
  rehearsal: "REHEARSAL",
  meeting: "MEETING",
};

export const PARTICIPANT_ROLE_LABELS = {
  performer: "On stage",
  organizer: "Organisers",
  volunteer: "Volunteers",
  crew: "Crew",
} as const;

export const STATUS_TONE = {
  draft: "amber",
  published: "lime",
  cancelled: "danger",
  completed: "sage",
} as const;

export const ACCENT_SWATCHES = ["#ff6b4a", "#c6f432", "#7c5cff", "#2ec4b6", "#f0b429", "#ff4f9a", "#4d8bff", "#f3efe2"];
