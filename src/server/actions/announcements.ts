"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  acknowledgeAnnouncement,
  acknowledgementSummary,
  archiveAnnouncement,
  createAnnouncement,
  togglePin,
  updateAnnouncement,
} from "../services/announcements";

const PATHS = ["/admin/announcements", "/dashboard", "/announcements"];

export async function createAnnouncementAction(input: unknown) {
  return run((actor) => createAnnouncement(db, actor, input), {
    revalidate: PATHS,
    message: "Announcement sent",
    limit: { name: "announce", max: 20, windowSeconds: 600 },
  });
}
export async function updateAnnouncementAction(input: unknown) {
  return run((actor) => updateAnnouncement(db, actor, input), { revalidate: PATHS, message: "Saved" });
}
export async function togglePinAction(id: string) {
  return run((actor) => togglePin(db, actor, id), { revalidate: PATHS });
}
export async function archiveAnnouncementAction(id: string) {
  return run((actor) => archiveAnnouncement(db, actor, id), { revalidate: PATHS, message: "Archived" });
}
export async function acknowledgeAnnouncementAction(id: string) {
  return run((actor) => acknowledgeAnnouncement(db, actor, id), { revalidate: ["/dashboard", "/announcements"], message: "Thanks — noted" });
}
export async function acknowledgementSummaryAction(id: string) {
  return run((actor) => acknowledgementSummary(db, actor, id));
}
