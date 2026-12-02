import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import type { Executor } from "@/db";
import {
  clubMemberships,
  memberPermissions,
  moderationActions,
  rolePermissions,
  userProfiles,
  users,
} from "@/db/schema";
import { ALL_PERMISSIONS, ROLE_RANK, type ClubRole, type Permission } from "@/lib/permissions";
import { AppError, forbidden } from "./errors";

export type MemberState = "onboarding" | "pending" | "active" | "suspended" | "rejected" | "removed";

export type Restriction = { id: string; reason: string; endsAt: Date | null };

export type Actor = {
  userId: string;
  email: string;
  name: string;
  image: string | null;
  displayName: string;
  hasProfile: boolean;
  role: ClubRole;
  /** Effective state — the single source of truth for what this person may do. */
  state: MemberState;
  suspension: Restriction | null;
  roomBan: Restriction | null;
  permissions: ReadonlySet<Permission>;
  isAdmin: boolean;
};

/**
 * Resolve everything authorization needs, fresh from the database, on every request.
 * Nothing here is taken from client input or cached in the session cookie, so a
 * suspension / role change takes effect on the very next request.
 */
export async function loadActor(db: Executor, userId: string, now = new Date()): Promise<Actor | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      image: users.image,
      displayName: userProfiles.displayName,
      avatarUrl: userProfiles.avatarUrl,
      profileUserId: userProfiles.userId,
      status: clubMemberships.status,
      role: clubMemberships.role,
    })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(eq(users.id, userId));
  if (!row) return null;

  const restrictions = await db
    .select({
      id: moderationActions.id,
      type: moderationActions.type,
      reason: moderationActions.reason,
      endsAt: moderationActions.endsAt,
    })
    .from(moderationActions)
    .where(
      and(
        eq(moderationActions.userId, userId),
        isNull(moderationActions.reversedAt),
        // 2-minute tolerance: starts_at defaults to the DB clock, `now` is the app clock.
        lte(moderationActions.startsAt, new Date(now.getTime() + 120_000)),
        or(isNull(moderationActions.endsAt), gt(moderationActions.endsAt, now)),
      ),
    );
  const pick = (type: "suspension" | "room_ban"): Restriction | null => {
    const r = restrictions.filter((x) => x.type === type);
    if (r.length === 0) return null;
    // The longest-running restriction wins (null = indefinite).
    r.sort((a, b) => (a.endsAt === null ? -1 : b.endsAt === null ? 1 : b.endsAt.getTime() - a.endsAt.getTime()));
    const top = r[0]!;
    return { id: top.id, reason: top.reason, endsAt: top.endsAt };
  };
  const suspension = pick("suspension");
  const roomBan = pick("room_ban");

  const hasProfile = row.profileUserId !== null;
  let state: MemberState;
  if (!hasProfile || row.status === null) state = "onboarding";
  else if (row.status === "pending") state = "pending";
  else if (row.status === "rejected") state = "rejected";
  else if (row.status === "removed") state = "removed";
  else state = suspension ? "suspended" : "active";

  const role: ClubRole = row.role ?? "member";
  const permissions = new Set<Permission>();
  if (state === "active") {
    if (role === "super_admin") {
      for (const p of ALL_PERMISSIONS) permissions.add(p);
    } else {
      const fromRole = await db
        .select({ key: rolePermissions.permissionKey })
        .from(rolePermissions)
        .where(eq(rolePermissions.role, role));
      for (const r of fromRole) permissions.add(r.key as Permission);
      const overrides = await db
        .select({ key: memberPermissions.permissionKey, granted: memberPermissions.granted })
        .from(memberPermissions)
        .where(eq(memberPermissions.userId, userId));
      for (const o of overrides) {
        if (o.granted) permissions.add(o.key as Permission);
        else permissions.delete(o.key as Permission);
      }
    }
  }

  return {
    userId: row.id,
    email: row.email,
    name: row.name,
    image: row.avatarUrl ?? row.image,
    displayName: row.displayName ?? row.name,
    hasProfile,
    role,
    state,
    suspension,
    roomBan,
    permissions,
    isAdmin: permissions.size > 0,
  };
}

/* ───────────── Guards (throw AppError; used by every service) ───────────── */

export function assertActiveMember(actor: Actor): void {
  if (actor.state === "active") return;
  const msg: Record<Exclude<MemberState, "active">, string> = {
    onboarding: "Finish setting up your profile first.",
    pending: "Your membership is waiting for admin approval.",
    suspended: "Your membership is suspended.",
    rejected: "Your membership application was not approved.",
    removed: "You are no longer a member of the club.",
  };
  throw new AppError("FORBIDDEN", msg[actor.state]);
}

export function can(actor: Actor, permission: Permission): boolean {
  return actor.state === "active" && actor.permissions.has(permission);
}

export function assertCan(actor: Actor, permission: Permission): void {
  assertActiveMember(actor);
  if (!actor.permissions.has(permission)) throw forbidden();
}

/** Only approved, non-suspended members without an active room ban may use the room. */
export function assertCanBook(actor: Actor): void {
  assertActiveMember(actor);
  if (actor.roomBan) {
    const until = actor.roomBan.endsAt
      ? ` until ${actor.roomBan.endsAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`
      : "";
    throw new AppError("FORBIDDEN", `Your music room access is revoked${until}. Reason: ${actor.roomBan.reason}`);
  }
}

export function outranks(actor: Actor, targetRole: ClubRole): boolean {
  return actor.role === "super_admin" || ROLE_RANK[actor.role] > ROLE_RANK[targetRole];
}
