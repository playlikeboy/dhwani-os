"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  cancelMeeting,
  completeMeeting,
  createMeeting,
  publishMeeting,
  rescheduleMeeting,
  rsvpMeeting,
  updateMeeting,
} from "../services/meetings";

const PATHS = ["/admin/meetings", "/meetings", "/dashboard", "/calendar"];

export async function createMeetingAction(input: unknown) {
  return run((a) => createMeeting(db, a, input), {
    revalidate: PATHS,
    limit: { name: "meeting-create", max: 20, windowSeconds: 3600 },
  });
}
export async function publishMeetingAction(meetingId: string) {
  return run((a) => publishMeeting(db, a, meetingId), { revalidate: PATHS, message: "Published — invitations are on their way" });
}
export async function updateMeetingAction(input: unknown) {
  return run((a) => updateMeeting(db, a, input), { revalidate: PATHS, message: "Meeting updated" });
}
export async function rescheduleMeetingAction(input: unknown) {
  return run((a) => rescheduleMeeting(db, a, input), { revalidate: PATHS, message: "Rescheduled — everyone has been told" });
}
export async function cancelMeetingAction(input: unknown) {
  return run((a) => cancelMeeting(db, a, input), { revalidate: PATHS, message: "Meeting cancelled" });
}
export async function completeMeetingAction(meetingId: string) {
  return run((a) => completeMeeting(db, a, meetingId), { revalidate: PATHS, message: "Marked completed" });
}
export async function rsvpMeetingAction(input: { meetingId: string; status: "going" | "not_going" | "maybe" }) {
  return run((a) => rsvpMeeting(db, a, input), {
    revalidate: ["/meetings", "/dashboard"],
    limit: { name: "meeting-rsvp", max: 30, windowSeconds: 300 },
  });
}
