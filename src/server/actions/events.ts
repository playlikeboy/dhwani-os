"use server";
import { db } from "@/db";
import { run } from "../action";
import { discoverBands } from "../services/bands";
import { searchFounderCandidates } from "../services/bands";
import {
  addParticipant,
  cancelEvent,
  completeEvent,
  createEvent,
  listEventRegistrations,
  markRegistrantAttended,
  publishEvent,
  removeParticipant,
  rsvp,
  setParticipantAttended,
  setRegistrationOpen,
  unpublishEvent,
  updateEvent,
} from "../services/events";

const ADMIN = ["/admin/events", "/events", "/dashboard"];

export async function rsvpAction(input: { eventId: string; status: "going" | "interested" | "cancelled" }) {
  return run((actor) => rsvp(db, actor, input), {
    limit: { name: "rsvp", max: 30, windowSeconds: 300 },
    revalidate: ["/events", "/dashboard"],
  });
}

export async function createEventAction(input: unknown) {
  return run((actor) => createEvent(db, actor, input), { revalidate: ADMIN, message: "Event drafted" });
}
export async function updateEventAction(input: unknown) {
  return run((actor) => updateEvent(db, actor, input), { revalidate: ADMIN, message: "Event updated" });
}
export async function publishEventAction(eventId: string) {
  return run((actor) => publishEvent(db, actor, eventId), { revalidate: ADMIN, message: "Published — members notified" });
}
export async function unpublishEventAction(eventId: string) {
  return run((actor) => unpublishEvent(db, actor, eventId), { revalidate: ADMIN, message: "Moved back to draft" });
}
export async function cancelEventAction(eventId: string, reason?: string) {
  return run((actor) => cancelEvent(db, actor, eventId, reason), { revalidate: ADMIN, message: "Event cancelled" });
}
export async function completeEventAction(eventId: string) {
  return run((actor) => completeEvent(db, actor, eventId), { revalidate: ADMIN, message: "Marked as completed" });
}
export async function setRegistrationOpenAction(eventId: string, open: boolean) {
  return run((actor) => setRegistrationOpen(db, actor, eventId, open), { revalidate: ADMIN });
}
export async function addParticipantAction(input: unknown) {
  return run((actor) => addParticipant(db, actor, input), { revalidate: ADMIN, message: "Added to the lineup" });
}
export async function removeParticipantAction(participantId: string) {
  return run((actor) => removeParticipant(db, actor, participantId), { revalidate: ADMIN, message: "Removed" });
}
export async function setParticipantAttendedAction(participantId: string, attended: boolean) {
  return run((actor) => setParticipantAttended(db, actor, participantId, attended), { revalidate: ADMIN });
}
export async function markRegistrantAttendedAction(eventId: string, userId: string, attended: boolean) {
  return run((actor) => markRegistrantAttended(db, actor, eventId, userId, attended), { revalidate: ADMIN });
}
export async function listRegistrationsAction(eventId: string) {
  return run((actor) => listEventRegistrations(db, actor, eventId));
}

/** Pickers for the lineup manager. */
export async function searchLineupCandidatesAction(q: string) {
  return run(
    async (actor) => {
      const [members, bands] = await Promise.all([
        searchFounderCandidates(db, actor, q ?? ""),
        discoverBands(db, actor, { q: q ?? "" }),
      ]);
      return {
        members: members.map((m) => ({ id: m.userId, name: m.displayName, image: m.avatarUrl, sub: m.primaryRole })),
        bands: bands.slice(0, 8).map((b) => ({ id: b.id, name: b.name, image: b.logoUrl, sub: b.primaryGenre })),
      };
    },
    { limit: { name: "lineup-search", max: 120, windowSeconds: 60 } },
  );
}
