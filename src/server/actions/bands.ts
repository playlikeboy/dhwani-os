"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  cancelInvitation,
  changeMemberRole,
  createBand,
  decideJoinRequest,
  disbandBand,
  inviteMember,
  leaveBand,
  removeMember,
  requestToJoin,
  respondToInvitation,
  searchFounderCandidates,
  searchInvitableMembers,
  setOpenPositions,
  transferLeadership,
  updateBand,
  withdrawJoinRequest,
} from "../services/bands";

const BANDS = ["/bands", "/dashboard"];

export async function createBandAction(input: unknown) {
  return run((actor) => createBand(db, actor, input), {
    limit: { name: "band-create", max: 5, windowSeconds: 3600 },
    revalidate: BANDS,
  });
}

export async function updateBandAction(bandId: string, input: unknown) {
  return run((actor) => updateBand(db, actor, bandId, input), { revalidate: BANDS, message: "Band updated" });
}

export async function setOpenPositionsAction(bandId: string, input: unknown) {
  return run((actor) => setOpenPositions(db, actor, bandId, input), { revalidate: BANDS, message: "Open positions saved" });
}

export async function inviteMemberAction(bandId: string, input: unknown) {
  return run((actor) => inviteMember(db, actor, bandId, input), {
    limit: { name: "band-invite", max: 30, windowSeconds: 3600 },
    revalidate: BANDS,
  });
}

export async function cancelInvitationAction(invitationId: string) {
  return run((actor) => cancelInvitation(db, actor, invitationId), { revalidate: BANDS, message: "Invitation cancelled" });
}

export async function decideJoinRequestAction(requestId: string, decision: "accept" | "reject") {
  return run((actor) => decideJoinRequest(db, actor, requestId, decision), { revalidate: BANDS });
}

export async function removeMemberAction(bandId: string, userId: string) {
  return run((actor) => removeMember(db, actor, bandId, userId), { revalidate: BANDS, message: "Member removed" });
}

export async function changeMemberRoleAction(bandId: string, userId: string, role: "co_leader" | "member") {
  return run((actor) => changeMemberRole(db, actor, bandId, userId, role), { revalidate: BANDS, message: "Role updated" });
}

export async function transferLeadershipAction(bandId: string, toUserId: string) {
  return run((actor) => transferLeadership(db, actor, bandId, toUserId), {
    revalidate: BANDS,
    message: "Leadership transferred",
  });
}

export async function disbandBandAction(bandId: string) {
  return run((actor) => disbandBand(db, actor, bandId), { revalidate: BANDS, message: "Band disbanded" });
}

export async function requestToJoinAction(bandId: string, input: unknown) {
  return run((actor) => requestToJoin(db, actor, bandId, input), {
    limit: { name: "band-request", max: 20, windowSeconds: 3600 },
    revalidate: BANDS,
  });
}

export async function withdrawJoinRequestAction(requestId: string) {
  return run((actor) => withdrawJoinRequest(db, actor, requestId), { revalidate: BANDS, message: "Request withdrawn" });
}

export async function respondToInvitationAction(invitationId: string, decision: "accept" | "reject") {
  return run((actor) => respondToInvitation(db, actor, invitationId, decision), { revalidate: BANDS });
}

export async function leaveBandAction(bandId: string) {
  return run((actor) => leaveBand(db, actor, bandId), { revalidate: BANDS, message: "You left the band" });
}

export async function searchInvitableAction(bandId: string, q: string) {
  return run((actor) => searchInvitableMembers(db, actor, bandId, q), {
    limit: { name: "band-search", max: 120, windowSeconds: 60 },
  });
}

export async function searchFoundersAction(q: string) {
  return run((actor) => searchFounderCandidates(db, actor, q), {
    limit: { name: "band-search", max: 120, windowSeconds: 60 },
  });
}
