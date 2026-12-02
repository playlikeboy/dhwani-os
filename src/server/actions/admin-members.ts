"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  approveMember,
  liftSuspension,
  listMembersAdmin,
  reinstateMember,
  rejectMember,
  removeMember,
  restoreRoomAccess,
  reverseModerationAction,
  revokeRoomAccess,
  setMemberPermission,
  setMemberRole,
  setRolePermission,
  suspendMember,
  warnMember,
} from "../services/members-admin";

const PATHS = ["/admin"];
const limit = { name: "admin-members", max: 120, windowSeconds: 600 };
const opts = (message?: string) => ({ revalidate: PATHS, limit, message });

export async function approveMemberAction(userId: string) {
  return run((a) => approveMember(db, a, userId), opts("Member approved"));
}
export async function rejectMemberAction(userId: string, reason: string) {
  return run((a) => rejectMember(db, a, userId, { reason }), opts("Application rejected"));
}
export async function suspendMemberAction(userId: string, input: { reason: string; days?: number }) {
  return run((a) => suspendMember(db, a, userId, input), opts("Membership suspended"));
}
export async function revokeRoomAccessAction(userId: string, input: { reason: string; days?: number }) {
  return run((a) => revokeRoomAccess(db, a, userId, input), opts("Room access revoked"));
}
export async function warnMemberAction(userId: string, reason: string) {
  return run((a) => warnMember(db, a, userId, { reason }), opts("Warning recorded"));
}
export async function liftSuspensionAction(userId: string, reason?: string) {
  return run((a) => liftSuspension(db, a, userId, { reason }), opts("Suspension lifted"));
}
export async function restoreRoomAccessAction(userId: string, reason?: string) {
  return run((a) => restoreRoomAccess(db, a, userId, { reason }), opts("Room access restored"));
}
export async function reverseModerationAction_(actionId: string, reason?: string) {
  return run((a) => reverseModerationAction(db, a, actionId, { reason }), opts("Action reversed"));
}
export async function removeMemberAction(userId: string, reason: string) {
  return run((a) => removeMember(db, a, userId, { reason }), opts("Member removed from the club"));
}
export async function reinstateMemberAction(userId: string, reason?: string) {
  return run((a) => reinstateMember(db, a, userId, { reason }), opts("Member reinstated"));
}
export async function setMemberRoleAction(userId: string, role: string) {
  return run((a) => setMemberRole(db, a, userId, { role }), opts("Role updated"));
}
export async function setMemberPermissionAction(userId: string, permission: string, mode: "grant" | "revoke" | "inherit") {
  return run((a) => setMemberPermission(db, a, userId, { permission, mode }), opts("Permission updated"));
}
export async function setRolePermissionAction(role: string, permission: string, enabled: boolean) {
  return run((a) => setRolePermission(db, a, { role, permission, enabled }), opts("Role permissions updated"));
}
/** Read action used by the "Add admin" picker. */
export async function searchActiveMembersAction(q: string) {
  return run(async (a) => {
    const res = await listMembersAdmin(db, a, { status: "active", q, limit: 10 });
    return res.items.map((m) => ({
      userId: m.userId,
      name: m.displayName ?? m.name,
      email: m.email,
      image: m.image,
      role: m.role,
      entryYear: m.entryYear,
    }));
  });
}
