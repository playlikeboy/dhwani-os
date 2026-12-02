"use server";
import { db } from "@/db";
import { run } from "../action";
import { assignBadge, createBadge, deleteBadge, revokeBadge, updateBadge } from "../services/badges";

const PATHS = ["/admin/roles", "/admin/members", "/members", "/profile"];
const limit = { name: "admin-badges", max: 120, windowSeconds: 600 };

export async function createBadgeAction(input: unknown) {
  return run((a) => createBadge(db, a, input), { revalidate: PATHS, limit, message: "Badge created" });
}

export async function updateBadgeAction(badgeId: string, input: unknown) {
  return run((a) => updateBadge(db, a, badgeId, input), { revalidate: PATHS, limit, message: "Badge updated" });
}

export async function deleteBadgeAction(badgeId: string) {
  return run((a) => deleteBadge(db, a, badgeId), { revalidate: PATHS, limit, message: "Badge deleted" });
}

export async function assignBadgeAction(userId: string, badgeId: string, note?: string) {
  return run((a) => assignBadge(db, a, { userId, badgeId, note }), {
    revalidate: [...PATHS, `/admin/members/${userId}`, `/members/${userId}`],
    limit,
    message: "Badge assigned",
  });
}

export async function revokeBadgeAction(userId: string, badgeId: string) {
  return run((a) => revokeBadge(db, a, userId, badgeId), {
    revalidate: [...PATHS, `/admin/members/${userId}`, `/members/${userId}`],
    limit,
    message: "Badge removed",
  });
}
