"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  adminAddMember,
  adminChangeLeader,
  adminRemoveMember,
  archiveBand,
  decideBand,
  reactivateBand,
  searchInvitableMembers,
  suspendBand,
} from "../services/bands";

const PATHS = ["/admin/bands", "/bands"];
const limit = { name: "admin-bands", max: 120, windowSeconds: 600 };

export async function decideBandAction(bandId: string, decision: "approve" | "reject", reason?: string) {
  return run((a) => decideBand(db, a, bandId, decision, reason), {
    revalidate: PATHS,
    limit,
    message: decision === "approve" ? "Band approved — it's live" : "Band request rejected",
  });
}
export async function suspendBandAction(bandId: string, reason: string) {
  return run((a) => suspendBand(db, a, bandId, reason), { revalidate: PATHS, limit, message: "Band suspended" });
}
export async function reactivateBandAction(bandId: string) {
  return run((a) => reactivateBand(db, a, bandId), { revalidate: PATHS, limit, message: "Band reactivated" });
}
export async function archiveBandAction(bandId: string, reason: string) {
  return run((a) => archiveBand(db, a, bandId, reason), { revalidate: PATHS, limit, message: "Band archived" });
}
export async function changeLeaderAction(bandId: string, userId: string) {
  return run((a) => adminChangeLeader(db, a, bandId, userId), { revalidate: PATHS, limit, message: "Leader changed" });
}
export async function adminAddMemberAction(bandId: string, userId: string, role: "co_leader" | "member") {
  return run((a) => adminAddMember(db, a, bandId, userId, role), { revalidate: PATHS, limit, message: "Member added" });
}
export async function adminRemoveMemberAction(bandId: string, userId: string, reason?: string) {
  return run((a) => adminRemoveMember(db, a, bandId, userId, reason), { revalidate: PATHS, limit, message: "Member removed" });
}
export async function searchBandCandidatesAction(bandId: string, q: string) {
  return run((a) => searchInvitableMembers(db, a, bandId, q, { admin: true }));
}
