import type { MeetingType } from "@/lib/validation/meeting";
export { MEETING_TYPE_LABELS, MEETING_AUDIENCE_LABELS } from "@/lib/validation/meeting";

/** Accent per meeting type — used for date blocks, calendar layer and cards. */
export const MEETING_TYPE_ACCENT: Record<MeetingType, string> = {
  general: "#c6f432",
  core_team: "#9b8cff",
  band: "#ff6b4a",
  event_planning: "#f0b429",
  auditions: "#5ad1c9",
  announcement: "#ff4f6d",
};

export const MEETING_STATUS_TONE = {
  draft: "outline",
  scheduled: "lime",
  cancelled: "danger",
  completed: "neutral",
} as const;

export const RSVP_LABELS = { going: "Going", maybe: "Maybe", not_going: "Not going" } as const;
