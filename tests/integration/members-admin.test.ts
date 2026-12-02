import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  bandMembers,
  bandMembershipHistory,
  bands,
  bookingEvents,
  bookingParticipants,
  bookings,
  clubMemberships,
  memberActivities,
  moderationActions,
  notifications,
  sessions,
  userProfiles,
} from "@/db/schema";
import { assertActiveMember, assertCanBook, loadActor, type Actor } from "@/server/actor";
import {
  approveMember,
  getMemberAdmin,
  getRolePermissionMatrix,
  liftSuspension,
  listAdmins,
  listAuditLogs,
  listMembersAdmin,
  listModerationActions,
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
} from "@/server/services/members-admin";
import { actorFor, closeDb, createUser, db, defaultRoom, member, resetDb } from "../helpers";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let root: Actor;
let admin: Actor;
let mod: Actor;
let alice: Actor;

beforeEach(async () => {
  await resetDb();
  root = await member({ role: "super_admin", name: "Root" });
  admin = await member({ role: "admin", name: "Admin" });
  mod = await member({ role: "moderator", name: "Mod" });
  alice = await member({ name: "Alice" });
});
afterAll(closeDb);

const fresh = (a: Actor | string, now?: Date) => actorFor(typeof a === "string" ? a : a.userId, now);
const forbidden = { code: "FORBIDDEN" };
const actionsFor = async (userId: string) =>
  (await db.select().from(auditLogs).where(eq(auditLogs.entityId, userId))).map((l) => l.action);

let slot = 0;
async function booking(requestedBy: string, startsInMs: number, opts: { status?: "confirmed" | "pending" | "completed" } = {}) {
  const room = await defaultRoom();
  // keep bookings non-overlapping regardless of the requested offset
  const startsAt = new Date(Date.now() + startsInMs + slot++ * 2 * HOUR);
  const [b] = await db
    .insert(bookings)
    .values({
      roomId: room.id,
      title: "Practice",
      type: "individual",
      requestedBy,
      createdBy: requestedBy,
      startsAt,
      endsAt: new Date(startsAt.getTime() + HOUR),
      status: opts.status ?? "confirmed",
    })
    .returning();
  return b!;
}

async function band(name: string, members: Array<[string, "leader" | "co_leader" | "member"]>) {
  const [b] = await db
    .insert(bands)
    .values({
      name,
      slug: name.toLowerCase().replace(/\W+/g, "-"),
      description: "A band",
      primaryGenre: "Rock",
      status: "approved",
      createdBy: members[0]![0],
    })
    .returning();
  let i = 0;
  for (const [userId, role] of members) {
    await db.insert(bandMembers).values({ bandId: b!.id, userId, role, joinedAt: new Date(Date.now() - (100 - i++) * DAY) });
  }
  return b!;
}

describe("membership approval", () => {
  it("approves a pending applicant: state flips, audit + notification written", async () => {
    const id = await createUser({ status: "pending" });
    expect((await fresh(id)).state).toBe("pending");
    expect(() => assertActiveMember({ ...alice, state: "pending" })).toThrow();

    await approveMember(db, mod, id);
    const after = await fresh(id);
    expect(after.state).toBe("active");
    expect(() => assertCanBook(after)).not.toThrow();

    const [m] = await db.select().from(clubMemberships).where(eq(clubMemberships.userId, id));
    expect(m).toMatchObject({ status: "active", decidedBy: mod.userId });
    expect(m!.joinedAt).not.toBeNull();
    expect(await actionsFor(id)).toContain("membership.approved");
    const notes = await db.select().from(notifications).where(eq(notifications.userId, id));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.category).toBe("membership");

    await expect(approveMember(db, mod, id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects with a reason; a rejected applicant can still be approved later", async () => {
    const id = await createUser({ status: "pending" });
    await expect(rejectMember(db, admin, id, { reason: "" })).rejects.toMatchObject({ code: "VALIDATION" });
    await rejectMember(db, admin, id, { reason: "Not a BIT Mesra student" });
    expect((await fresh(id)).state).toBe("rejected");
    const [m] = await db.select().from(clubMemberships).where(eq(clubMemberships.userId, id));
    expect(m!.decisionReason).toBe("Not a BIT Mesra student");
    await expect(rejectMember(db, admin, id, { reason: "again" })).rejects.toMatchObject({ code: "CONFLICT" });

    await approveMember(db, admin, id);
    expect((await fresh(id)).state).toBe("active");
  });

  it("returns NOT_FOUND for people who never onboarded", async () => {
    const bare = await createUser({ bare: true });
    await expect(approveMember(db, admin, bare)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("authorization", () => {
  it("a plain member is refused by every admin function", async () => {
    const target = await member();
    const pending = await createUser({ status: "pending" });
    const calls: Array<() => Promise<unknown>> = [
      () => listMembersAdmin(db, alice),
      () => getMemberAdmin(db, alice, target.userId),
      () => listAdmins(db, alice),
      () => listModerationActions(db, alice),
      () => listAuditLogs(db, alice),
      () => approveMember(db, alice, pending),
      () => rejectMember(db, alice, pending, { reason: "nope" }),
      () => suspendMember(db, alice, target.userId, { reason: "nope", days: 3 }),
      () => revokeRoomAccess(db, alice, target.userId, { reason: "nope", days: 3 }),
      () => warnMember(db, alice, target.userId, { reason: "nope" }),
      () => liftSuspension(db, alice, target.userId),
      () => restoreRoomAccess(db, alice, target.userId),
      () => reverseModerationAction(db, alice, randomUUID()),
      () => removeMember(db, alice, target.userId, { reason: "nope" }),
      () => reinstateMember(db, alice, target.userId),
      () => setMemberRole(db, alice, target.userId, { role: "admin" }),
      () => setMemberRole(db, alice, alice.userId, { role: "super_admin" }),
      () => setMemberPermission(db, alice, target.userId, { permission: "events.manage", mode: "grant" }),
      () => getRolePermissionMatrix(db, alice),
      () => setRolePermission(db, alice, { role: "member", permission: "settings.manage", enabled: true }),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject(forbidden);
    expect((await fresh(alice)).role).toBe("member");
    expect((await fresh(target)).state).toBe("active");
  });

  it("a stale admin Actor object is useless once the admin is suspended (fresh load has no permissions)", async () => {
    await suspendMember(db, root, admin.userId, { reason: "Misuse of admin tools", days: 7 });
    const now = await fresh(admin);
    expect(now.state).toBe("suspended");
    expect(now.permissions.size).toBe(0);
    await expect(suspendMember(db, now, alice.userId, { reason: "revenge", days: 1 })).rejects.toMatchObject(forbidden);
  });

  it("moderators cannot act on admins or on other moderators; admins cannot act on super admins", async () => {
    const mod2 = await member({ role: "moderator" });
    await expect(suspendMember(db, mod, admin.userId, { reason: "nope", days: 1 })).rejects.toMatchObject(forbidden);
    await expect(revokeRoomAccess(db, mod, admin.userId, { reason: "nope" })).rejects.toMatchObject(forbidden);
    await expect(warnMember(db, mod, mod2.userId, { reason: "nope" })).rejects.toMatchObject(forbidden);
    await expect(suspendMember(db, admin, root.userId, { reason: "coup", days: 1 })).rejects.toMatchObject(forbidden);
    await expect(removeMember(db, admin, root.userId, { reason: "coup" })).rejects.toMatchObject(forbidden);
    // moderators hold members.moderate but not members.remove
    await expect(removeMember(db, mod, alice.userId, { reason: "nope" })).rejects.toMatchObject(forbidden);
    expect((await fresh(admin)).state).toBe("active");
    expect((await fresh(root)).state).toBe("active");
  });

  it("nobody can act on themselves", async () => {
    await expect(suspendMember(db, admin, admin.userId, { reason: "self", days: 1 })).rejects.toMatchObject(forbidden);
    await expect(removeMember(db, root, root.userId, { reason: "self" })).rejects.toMatchObject(forbidden);
    await expect(setMemberRole(db, root, root.userId, { role: "member" })).rejects.toMatchObject(forbidden);
    await expect(setMemberRole(db, admin, admin.userId, { role: "super_admin" })).rejects.toMatchObject(forbidden);
  });
});

describe("suspension", () => {
  it("takes effect immediately, expires on its own, and can be lifted", async () => {
    const res = await suspendMember(db, mod, alice.userId, { reason: "Broke the snare", days: 14 });
    expect(res.endsAt!.getTime() - Date.now()).toBeGreaterThan(13.9 * DAY);

    const during = await fresh(alice);
    expect(during.state).toBe("suspended");
    expect(during.suspension).toMatchObject({ reason: "Broke the snare" });
    expect(() => assertActiveMember(during)).toThrow(/suspended/i);
    expect(() => assertCanBook(during)).toThrow();

    // automatically over once ends_at passes — no job required
    const later = await fresh(alice, new Date(Date.now() + 15 * DAY));
    expect(later.state).toBe("active");
    expect(later.suspension).toBeNull();

    await expect(suspendMember(db, mod, alice.userId, { reason: "again", days: 1 })).rejects.toMatchObject({ code: "CONFLICT" });

    await liftSuspension(db, mod, alice.userId, { reason: "Paid for the snare" });
    expect((await fresh(alice)).state).toBe("active");
    const [action] = await db.select().from(moderationActions).where(eq(moderationActions.userId, alice.userId));
    expect(action).toMatchObject({ type: "suspension", reversedBy: mod.userId, reversalReason: "Paid for the snare" });
    expect(action!.reversedAt).not.toBeNull();
    await expect(liftSuspension(db, mod, alice.userId)).rejects.toMatchObject({ code: "CONFLICT" });

    const actions = await actionsFor(alice.userId);
    expect(actions).toEqual(expect.arrayContaining(["member.suspended", "member.suspension_lifted"]));
  });

  it("supports indefinite suspensions and explicit end dates; rejects past end dates", async () => {
    await suspendMember(db, admin, alice.userId, { reason: "Until the committee meets" });
    expect((await fresh(alice, new Date(Date.now() + 400 * DAY))).state).toBe("suspended");
    await liftSuspension(db, admin, alice.userId);

    await expect(
      suspendMember(db, admin, alice.userId, { reason: "bad date", endsAt: new Date(Date.now() - DAY) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      suspendMember(db, admin, alice.userId, { reason: "both", days: 2, endsAt: new Date(Date.now() + DAY) }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    const end = new Date(Date.now() + 3 * DAY);
    const res = await suspendMember(db, admin, alice.userId, { reason: "Three days", endsAt: end });
    expect(res.endsAt!.getTime()).toBe(end.getTime());
  });

  it("cancels the member's own bookings inside the window only, with a history row", async () => {
    const soon = await booking(alice.userId, 2 * DAY);
    const far = await booking(alice.userId, 30 * DAY);
    const past = await booking(alice.userId, -5 * DAY, { status: "completed" });
    const others = await booking(mod.userId, 3 * DAY);
    const buddy = await member();
    await db.insert(bookingParticipants).values({ bookingId: soon.id, userId: buddy.userId });

    const res = await suspendMember(db, admin, alice.userId, { reason: "Seven day break", days: 7 });
    expect(res.cancelledBookings).toBe(1);

    const status = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
    expect(await status(soon.id)).toMatchObject({ status: "cancelled", cancelledBy: admin.userId });
    expect((await status(far.id)).status).toBe("confirmed");
    expect((await status(past.id)).status).toBe("completed");
    expect((await status(others.id)).status).toBe("confirmed");

    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, soon.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ action: "cancelled", fromStatus: "confirmed", toStatus: "cancelled" });
    const buddyNotes = await db.select().from(notifications).where(eq(notifications.userId, buddy.userId));
    expect(buddyNotes.map((n) => n.category)).toEqual(["booking"]);
  });
});

describe("room access", () => {
  it("revoking room access blocks booking but leaves the membership fully active", async () => {
    await revokeRoomAccess(db, mod, alice.userId, { reason: "Left the amps on", days: 14 });
    const a = await fresh(alice);
    expect(a.state).toBe("active");
    expect(a.suspension).toBeNull();
    expect(a.roomBan).toMatchObject({ reason: "Left the amps on" });
    expect(() => assertActiveMember(a)).not.toThrow();
    expect(() => assertCanBook(a)).toThrow(/room access is revoked/i);

    // expires by itself after 14 days
    const later = await fresh(alice, new Date(Date.now() + 15 * DAY));
    expect(later.roomBan).toBeNull();
    expect(() => assertCanBook(later)).not.toThrow();

    await restoreRoomAccess(db, mod, alice.userId, { reason: "Apologised" });
    const restored = await fresh(alice);
    expect(restored.roomBan).toBeNull();
    expect(() => assertCanBook(restored)).not.toThrow();
    expect(await actionsFor(alice.userId)).toEqual(
      expect.arrayContaining(["member.room_access_revoked", "member.room_access_restored"]),
    );
    await expect(restoreRoomAccess(db, mod, alice.userId)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("a single action can be reversed by id, but not twice", async () => {
    const { actionId } = await revokeRoomAccess(db, admin, alice.userId, { reason: "Noise complaint" });
    await reverseModerationAction(db, admin, actionId, { reason: "Mistaken identity" });
    expect((await fresh(alice)).roomBan).toBeNull();
    await expect(reverseModerationAction(db, admin, actionId)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(reverseModerationAction(db, admin, randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("warnings are recorded without restricting anything", async () => {
    await warnMember(db, mod, alice.userId, { reason: "Please wind the cables" });
    const a = await fresh(alice);
    expect(a.state).toBe("active");
    expect(a.roomBan).toBeNull();
    expect(() => assertCanBook(a)).not.toThrow();
    const rows = await listModerationActions(db, mod, { type: "warning" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userName: "Alice", createdByName: "Mod", active: false });
  });
});

describe("the three sanctions are different operations", () => {
  it("room ban ≠ suspension ≠ removal", async () => {
    const banned = await member({ name: "Banned" });
    const suspended = await member({ name: "Suspended" });
    const removed = await member({ name: "Removed" });
    await revokeRoomAccess(db, admin, banned.userId, { reason: "Room misuse", days: 14 });
    await suspendMember(db, admin, suspended.userId, { reason: "Conduct", days: 14 });
    await removeMember(db, admin, removed.userId, { reason: "Left college" });

    const b = await fresh(banned);
    expect(b.state).toBe("active");
    expect(() => assertActiveMember(b)).not.toThrow();
    expect(() => assertCanBook(b)).toThrow();

    const s = await fresh(suspended);
    expect(s.state).toBe("suspended");
    expect(s.roomBan).toBeNull();
    expect(() => assertActiveMember(s)).toThrow(/suspended/i);

    const r = await fresh(removed);
    expect(r.state).toBe("removed");
    expect(r.suspension).toBeNull();
    expect(() => assertActiveMember(r)).toThrow(/no longer a member/i);

    const status = async (id: string) =>
      (await db.select().from(clubMemberships).where(eq(clubMemberships.userId, id)))[0]!.status;
    expect(await status(banned.userId)).toBe("active");
    expect(await status(suspended.userId)).toBe("active");
    expect(await status(removed.userId)).toBe("removed");

    const types = async (id: string) =>
      (await db.select().from(moderationActions).where(eq(moderationActions.userId, id))).map((a) => a.type);
    expect(await types(banned.userId)).toEqual(["room_ban"]);
    expect(await types(suspended.userId)).toEqual(["suspension"]);
    expect(await types(removed.userId)).toEqual(["removal"]);

    // time heals a ban and a suspension — never a removal
    const future = new Date(Date.now() + 30 * DAY);
    expect((await fresh(banned, future)).roomBan).toBeNull();
    expect((await fresh(suspended, future)).state).toBe("active");
    expect((await fresh(removed, future)).state).toBe("removed");

    const list = await listMembersAdmin(db, admin, {});
    expect(list.counts).toMatchObject({ suspended: 1, room_banned: 1, removed: 1 });
    expect((await listMembersAdmin(db, admin, { status: "suspended" })).items.map((i) => i.name)).toEqual(["Suspended"]);
    expect((await listMembersAdmin(db, admin, { status: "room_banned" })).items.map((i) => i.name)).toEqual(["Banned"]);
    expect((await listMembersAdmin(db, admin, { status: "removed" })).items.map((i) => i.name)).toEqual(["Removed"]);
    expect((await listModerationActions(db, admin, { activeOnly: true })).map((a) => a.type).sort()).toEqual([
      "room_ban",
      "suspension",
    ]);
  });
});

describe("removal", () => {
  it("signs the member out, cancels future bookings, keeps history, strips roles", async () => {
    const target = await member({ role: "moderator", name: "Leaver" });
    await db.insert(sessions).values([
      { id: randomUUID(), token: randomUUID(), userId: target.userId, expiresAt: new Date(Date.now() + DAY) },
      { id: randomUUID(), token: randomUUID(), userId: alice.userId, expiresAt: new Date(Date.now() + DAY) },
    ]);
    const future = await booking(target.userId, 2 * DAY);
    const pending = await booking(target.userId, 5 * DAY, { status: "pending" });
    const past = await booking(target.userId, -3 * DAY, { status: "completed" });
    const alices = await booking(alice.userId, 4 * DAY);
    const alicesPast = await booking(alice.userId, -6 * DAY, { status: "completed" });
    await db.insert(bookingParticipants).values([
      { bookingId: alices.id, userId: target.userId },
      { bookingId: alicesPast.id, userId: target.userId },
    ]);
    await setMemberPermission(db, root, target.userId, { permission: "events.manage", mode: "grant" });

    const res = await removeMember(db, admin, target.userId, { reason: "Graduated" });
    expect(res.cancelledBookings).toBe(2);

    const after = await fresh(target);
    expect(after).toMatchObject({ state: "removed", role: "member", isAdmin: false });
    expect(after.permissions.size).toBe(0);

    expect(await db.select().from(sessions).where(eq(sessions.userId, target.userId))).toHaveLength(0);
    expect(await db.select().from(sessions).where(eq(sessions.userId, alice.userId))).toHaveLength(1);

    const get = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
    expect(await get(future.id)).toMatchObject({ status: "cancelled", cancelReason: expect.stringMatching(/removed/i) });
    expect((await get(pending.id)).status).toBe("cancelled");
    expect((await get(past.id)).status).toBe("completed"); // history untouched
    expect((await get(alices.id)).status).toBe("confirmed"); // other people's sessions go on
    expect(await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, pending.id))).toHaveLength(1);

    const stillIn = async (bookingId: string) =>
      (
        await db
          .select()
          .from(bookingParticipants)
          .where(and(eq(bookingParticipants.bookingId, bookingId), eq(bookingParticipants.userId, target.userId)))
      ).length;
    expect(await stillIn(alices.id)).toBe(0); // dropped from upcoming sessions
    expect(await stillIn(alicesPast.id)).toBe(1); // past participation is history

    expect(await actionsFor(target.userId)).toContain("member.removed");
    await expect(removeMember(db, admin, target.userId, { reason: "again" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(suspendMember(db, admin, target.userId, { reason: "x y z", days: 1 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("never leaves a band leaderless: sole leader hands over to the senior co-leader", async () => {
    const leader = await member({ name: "Leader" });
    const old = await member({ name: "Oldest" });
    const co = await member({ name: "CoLead" });
    const solo = await band("Solo Act", [[leader.userId, "leader"]]);
    const b = await band("Feedback Loop", [
      [leader.userId, "leader"],
      [old.userId, "member"],
      [co.userId, "co_leader"],
    ]);

    const res = await removeMember(db, admin, leader.userId, { reason: "Left the club" });
    expect(res.bandsLeft).toBe(2);

    const roster = await db.select().from(bandMembers).where(eq(bandMembers.bandId, b.id));
    const row = (id: string) => roster.find((r) => r.userId === id)!;
    expect(row(leader.userId).leftAt).not.toBeNull();
    expect(row(co.userId)).toMatchObject({ role: "leader", leftAt: null });
    expect(row(old.userId)).toMatchObject({ role: "member", leftAt: null });
    expect(roster).toHaveLength(3); // membership rows are kept as history

    const history = await db.select().from(bandMembershipHistory).where(eq(bandMembershipHistory.bandId, b.id));
    expect(history.map((h) => h.action).sort()).toEqual(["leadership_transferred", "removed"]);

    const [soloBand] = await db.select().from(bands).where(eq(bands.id, solo.id));
    expect(soloBand!.status).toBe("archived");
    const [live] = await db.select().from(bands).where(eq(bands.id, b.id));
    expect(live!.status).toBe("approved");

    const coNotes = await db.select().from(notifications).where(eq(notifications.userId, co.userId));
    expect(coNotes.some((n) => /now lead/i.test(n.title))).toBe(true);
  });

  it("falls back to the longest-standing member when there is no co-leader", async () => {
    const leader = await member();
    const first = await member();
    const second = await member();
    const b = await band("No Deputies", [
      [leader.userId, "leader"],
      [first.userId, "member"],
      [second.userId, "member"],
    ]);
    await removeMember(db, admin, leader.userId, { reason: "Left the club" });
    const roster = await db.select().from(bandMembers).where(eq(bandMembers.bandId, b.id));
    expect(roster.find((r) => r.userId === first.userId)!.role).toBe("leader");
    expect(roster.find((r) => r.userId === second.userId)!.role).toBe("member");
  });

  it("reinstates as a plain member and marks the removal reversed", async () => {
    const target = await member({ role: "moderator" });
    await removeMember(db, admin, target.userId, { reason: "Inactive for a year" });
    await expect(approveMember(db, admin, target.userId)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(reinstateMember(db, mod, target.userId)).rejects.toMatchObject(forbidden);

    await reinstateMember(db, admin, target.userId, { reason: "Back on campus" });
    const after = await fresh(target);
    expect(after).toMatchObject({ state: "active", role: "member", isAdmin: false });
    const [action] = await db.select().from(moderationActions).where(eq(moderationActions.userId, target.userId));
    expect(action).toMatchObject({ type: "removal", reversedBy: admin.userId });
    await expect(reinstateMember(db, admin, target.userId)).rejects.toMatchObject({ code: "CONFLICT" });
    // removal actions cannot be reversed through the generic path
    await removeMember(db, admin, target.userId, { reason: "Gone again" });
    const rows = await db.select().from(moderationActions).where(eq(moderationActions.userId, target.userId));
    const open = rows.find((r) => r.reversedAt === null)!;
    await expect(reverseModerationAction(db, admin, open.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("moderation and audit rows cannot be deleted", async () => {
    await warnMember(db, admin, alice.userId, { reason: "Keep it down" });
    await expect(db.delete(moderationActions)).rejects.toThrow();
    await expect(db.delete(auditLogs)).rejects.toThrow();
  });
});

describe("roles", () => {
  it("only a super admin can grant or revoke admin roles", async () => {
    await expect(setMemberRole(db, admin, alice.userId, { role: "admin" })).rejects.toMatchObject(forbidden);
    await expect(setMemberRole(db, admin, alice.userId, { role: "super_admin" })).rejects.toMatchObject(forbidden);
    await expect(setMemberRole(db, mod, alice.userId, { role: "moderator" })).rejects.toMatchObject(forbidden);
    const admin2 = await member({ role: "admin" });
    await expect(setMemberRole(db, admin, admin2.userId, { role: "member" })).rejects.toMatchObject(forbidden);
    expect((await fresh(alice)).role).toBe("member");

    await setMemberRole(db, root, alice.userId, { role: "admin" });
    const promoted = await fresh(alice);
    expect(promoted).toMatchObject({ role: "admin", isAdmin: true });
    expect(promoted.permissions.has("members.remove")).toBe(true);

    // the new admin can now administer, but still cannot mint more admins
    const bob = await member();
    await expect(setMemberRole(db, promoted, bob.userId, { role: "admin" })).rejects.toMatchObject(forbidden);

    await setMemberRole(db, root, alice.userId, { role: "member" });
    expect((await fresh(alice)).permissions.size).toBe(0);
    expect(await actionsFor(alice.userId)).toEqual(expect.arrayContaining(["member.role_changed"]));
  });

  it("admins manage moderators", async () => {
    await setMemberRole(db, admin, alice.userId, { role: "moderator" });
    expect((await fresh(alice)).permissions.has("members.moderate")).toBe(true);
    await expect(setMemberRole(db, admin, alice.userId, { role: "moderator" })).rejects.toMatchObject({ code: "CONFLICT" });
    await setMemberRole(db, admin, alice.userId, { role: "member" });
    expect((await fresh(alice)).isAdmin).toBe(false);
    await expect(setMemberRole(db, admin, alice.userId, { role: "wizard" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("only active members can hold a role", async () => {
    const pending = await createUser({ status: "pending" });
    await expect(setMemberRole(db, root, pending, { role: "admin" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("the club always keeps a super admin", async () => {
    // the only super admin cannot step down or be removed by anyone
    await expect(setMemberRole(db, root, root.userId, { role: "admin" })).rejects.toMatchObject(forbidden);
    await expect(setMemberRole(db, admin, root.userId, { role: "member" })).rejects.toMatchObject(forbidden);
    await expect(removeMember(db, admin, root.userId, { reason: "takeover" })).rejects.toMatchObject(forbidden);
    await expect(suspendMember(db, admin, root.userId, { reason: "takeover" })).rejects.toMatchObject(forbidden);

    // with a second super admin, one may demote the other — one always remains
    await setMemberRole(db, root, admin.userId, { role: "super_admin" });
    const root2 = await fresh(admin);
    await setMemberRole(db, root2, root.userId, { role: "member" });
    const supers = await db.select().from(clubMemberships).where(eq(clubMemberships.role, "super_admin"));
    expect(supers.map((s) => s.userId)).toEqual([root2.userId]);
    await expect(setMemberRole(db, root2, root2.userId, { role: "member" })).rejects.toMatchObject(forbidden);
  });

  it("lists everyone with an elevated role, highest first", async () => {
    const rows = await listAdmins(db, mod);
    expect(rows.map((r) => r.role)).toEqual(["super_admin", "admin", "moderator"]);
    expect(rows.map((r) => r.name)).toEqual(["Root", "Admin", "Mod"]);
  });
});

describe("fine-grained permissions", () => {
  it("grant and revoke overrides are reflected by loadActor; inherit restores the role default", async () => {
    await setMemberPermission(db, admin, alice.userId, { permission: "events.manage", mode: "grant" });
    let a = await fresh(alice);
    expect([...a.permissions]).toEqual(["events.manage"]);
    expect(a.isAdmin).toBe(true);
    await expect(suspendMember(db, a, mod.userId, { reason: "nope", days: 1 })).rejects.toMatchObject(forbidden);

    await setMemberPermission(db, admin, mod.userId, { permission: "members.approve", mode: "revoke" });
    let m = await fresh(mod);
    expect(m.permissions.has("members.approve")).toBe(false);
    expect(m.permissions.has("members.moderate")).toBe(true);
    const pending = await createUser({ status: "pending" });
    await expect(approveMember(db, m, pending)).rejects.toMatchObject(forbidden);

    await setMemberPermission(db, admin, mod.userId, { permission: "members.approve", mode: "inherit" });
    m = await fresh(mod);
    expect(m.permissions.has("members.approve")).toBe(true);

    await setMemberPermission(db, admin, alice.userId, { permission: "events.manage", mode: "inherit" });
    a = await fresh(alice);
    expect(a.permissions.size).toBe(0);
    expect(a.isAdmin).toBe(false);
  });

  it("you cannot grant what you do not hold, nor edit super admins, nor invent permissions", async () => {
    await setMemberPermission(db, root, admin.userId, { permission: "audit.view", mode: "revoke" });
    const limited = await fresh(admin);
    expect(limited.permissions.has("audit.view")).toBe(false);
    await expect(
      setMemberPermission(db, limited, alice.userId, { permission: "audit.view", mode: "grant" }),
    ).rejects.toMatchObject(forbidden);
    await expect(listAuditLogs(db, limited)).rejects.toMatchObject(forbidden);

    const root2 = await member({ role: "super_admin" });
    await expect(
      setMemberPermission(db, root, root2.userId, { permission: "audit.view", mode: "revoke" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      setMemberPermission(db, root, alice.userId, { permission: "club.destroy", mode: "grant" }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    // moderators have no roles.manage
    await expect(
      setMemberPermission(db, mod, alice.userId, { permission: "members.view", mode: "grant" }),
    ).rejects.toMatchObject(forbidden);
  });

  it("suspended members lose every permission, including explicit grants", async () => {
    await setMemberPermission(db, admin, alice.userId, { permission: "events.manage", mode: "grant" });
    await suspendMember(db, admin, alice.userId, { reason: "Time out", days: 2 });
    const a = await fresh(alice);
    expect(a.permissions.size).toBe(0);
    expect(a.isAdmin).toBe(false);
  });

  it("the role matrix is readable by role managers and editable only by super admins", async () => {
    const matrix = await getRolePermissionMatrix(db, admin);
    expect(matrix.editable).toBe(false);
    expect(matrix.roles.member).toEqual([]);
    expect(matrix.roles.moderator).toContain("members.moderate");
    expect(matrix.roles.super_admin).toHaveLength(matrix.permissions.length);

    await expect(
      setRolePermission(db, admin, { role: "moderator", permission: "bookings.manage", enabled: true }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      setRolePermission(db, root, { role: "super_admin", permission: "audit.view", enabled: false }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await setRolePermission(db, root, { role: "moderator", permission: "bookings.manage", enabled: true });
    expect((await fresh(mod)).permissions.has("bookings.manage")).toBe(true);
    await setRolePermission(db, root, { role: "moderator", permission: "bookings.manage", enabled: false });
    expect((await fresh(mod)).permissions.has("bookings.manage")).toBe(false);
    expect((await getRolePermissionMatrix(db, root)).editable).toBe(true);
  });
});

describe("admin read models", () => {
  it("lists members with state, stats, search and filters", async () => {
    const pending = await createUser({ status: "pending", name: "Pending Pat" });
    await createUser({ bare: true, name: "Never Onboarded" });
    await db.update(userProfiles).set({ rollNo: "BTECH/10066/23", entryYear: 2023 }).where(eq(userProfiles.userId, alice.userId));
    const b = await booking(alice.userId, -2 * DAY, { status: "completed" });
    await booking(alice.userId, 3 * DAY);
    await db.insert(memberActivities).values({
      userId: alice.userId,
      type: "individual_session",
      occurredOn: "2026-01-01",
      occurredAt: new Date(Date.now() - 2 * DAY),
      durationMinutes: 60,
      bookingId: b.id,
      description: "Practice",
    });
    await band("The Decibels", [[alice.userId, "leader"]]);

    const all = await listMembersAdmin(db, mod, {});
    expect(all.total).toBe(6);
    expect(all.counts).toMatchObject({ all: 6, pending: 1, active: 4, admins: 3 });
    const row = all.items.find((i) => i.userId === alice.userId)!;
    expect(row).toMatchObject({
      state: "active",
      role: "member",
      email: alice.email,
      rollNo: "BTECH/10066/23",
      entryYear: 2023,
      bookingsTotal: 2,
      bookingsAttended: 0,
      activeBands: 1,
      activity30d: 1,
    });
    expect(all.items.find((i) => i.name === "Never Onboarded")!.state).toBe("onboarding");

    expect((await listMembersAdmin(db, mod, { status: "pending" })).items.map((i) => i.userId)).toEqual([pending]);
    expect((await listMembersAdmin(db, mod, { status: "admins" })).total).toBe(3);
    expect((await listMembersAdmin(db, mod, { q: "ali" })).items.map((i) => i.name)).toEqual(["Alice"]);
    expect((await listMembersAdmin(db, mod, { q: "10066" })).items.map((i) => i.name)).toEqual(["Alice"]);
    expect((await listMembersAdmin(db, mod, { q: "100%" })).total).toBe(0);
    const paged = await listMembersAdmin(db, mod, { limit: 2, offset: 2 });
    expect(paged.items).toHaveLength(2);
    expect(paged.total).toBe(6);
  });

  it("member detail carries moderation history with admin names, overrides and audit trail", async () => {
    await warnMember(db, mod, alice.userId, { reason: "Tune before you play" });
    const { actionId } = await revokeRoomAccess(db, admin, alice.userId, { reason: "Late key return", days: 3 });
    await reverseModerationAction(db, root, actionId, { reason: "Key found" });
    await setMemberPermission(db, admin, alice.userId, { permission: "equipment.manage", mode: "grant" });

    const detail = await getMemberAdmin(db, mod, alice.userId);
    expect(detail).toMatchObject({ name: "Alice", state: "active", role: "member", roomBan: null, viewerCanActOn: true });
    expect(detail.effectivePermissions).toEqual(["equipment.manage"]);
    expect(detail.moderation.map((m) => m.type).sort()).toEqual(["room_ban", "warning"]);
    const ban = detail.moderation.find((m) => m.type === "room_ban")!;
    expect(ban).toMatchObject({ createdByName: "Admin", reversedByName: "Root", reversalReason: "Key found" });
    expect(detail.permissionOverrides).toEqual([
      expect.objectContaining({ permission: "equipment.manage", granted: true, grantedByName: "Admin" }),
    ]);
    expect(detail.audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(["member.warned", "member.room_access_revoked", "member.room_access_restored"]),
    );
    expect((await getMemberAdmin(db, mod, admin.userId)).viewerCanActOn).toBe(false);
    await expect(getMemberAdmin(db, mod, "nobody")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the audit log is filterable and restricted to audit.view", async () => {
    await suspendMember(db, admin, alice.userId, { reason: "Conduct review", days: 2 });
    await liftSuspension(db, admin, alice.userId);
    await expect(listAuditLogs(db, mod)).rejects.toMatchObject(forbidden); // moderators lack audit.view

    const all = await listAuditLogs(db, admin, {});
    expect(all.total).toBe(2);
    expect(all.items[0]).toMatchObject({ action: "member.suspension_lifted", actorName: "Admin" });
    expect(all.entityTypes).toEqual(["user"]);
    expect((await listAuditLogs(db, admin, { q: "suspended" })).total).toBe(1);
    expect((await listAuditLogs(db, admin, { actorId: root.userId })).total).toBe(0);
    expect((await listAuditLogs(db, admin, { entityType: "user", entityId: alice.userId, limit: 1 })).items).toHaveLength(1);
  });
});
