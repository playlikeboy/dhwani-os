import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditLogs,
  bandInvitations,
  bandJoinRequests,
  bandMembers,
  bandMembershipHistory,
  bands,
  bookings,
  clubSettings,
  moderationActions,
  notifications,
} from "@/db/schema";
import type { Actor } from "@/server/actor";
import { AppError } from "@/server/errors";
import {
  adminAddMember,
  adminChangeLeader,
  adminRemoveMember,
  archiveBand,
  cancelInvitation,
  changeMemberRole,
  createBand,
  decideBand,
  decideJoinRequest,
  disbandBand,
  discoverBands,
  getBandBookingHistory,
  getBandBySlug,
  inviteMember,
  leaveBand,
  listBandsAdmin,
  listMyBandInbox,
  listMyBands,
  reactivateBand,
  removeMember,
  requestToJoin,
  respondToInvitation,
  searchInvitableMembers,
  setOpenPositions,
  suspendBand,
  transferLeadership,
  updateBand,
  withdrawJoinRequest,
} from "@/server/services/bands";
import { actorFor, closeDb, createUser, db, defaultRoom, member, resetDb } from "../helpers";

let admin: Actor;
let leader: Actor;
let alice: Actor;
let bob: Actor;

const base = (name = "Raag Riot") => ({
  name,
  primaryGenre: "Rock",
  secondaryGenres: ["Fusion"],
  description: "Loud riffs with a classical backbone.",
});

async function expectError(p: Promise<unknown>, code: AppError["code"], match?: RegExp) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err, `expected ${code} but the call succeeded`).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe(code);
  if (match) expect((err as AppError).message).toMatch(match);
}

/** Create a band as `leader` and approve it. */
async function approvedBand(name = "Raag Riot", founders: Actor[] = []) {
  const band = await createBand(db, leader, { ...base(name), founderIds: founders.map((f) => f.userId) });
  await decideBand(db, admin, band.id, "approve");
  return band;
}

const activeRows = (bandId: string) =>
  db.select().from(bandMembers).where(and(eq(bandMembers.bandId, bandId), isNull(bandMembers.leftAt)));

beforeEach(async () => {
  await resetDb();
  admin = await member({ name: "Admin", role: "admin" });
  leader = await member({ name: "Leela Leader" });
  alice = await member({ name: "Alice", primaryRole: "drummer" });
  bob = await member({ name: "Bob", primaryRole: "bassist" });
});

afterAll(closeDb);

describe("band creation & approval", () => {
  it("creates a pending band that is hidden until an admin approves it", async () => {
    const band = await createBand(db, leader, {
      ...base(),
      founderIds: [alice.userId],
      openPositions: [{ role: "drummer", note: "Double pedal a plus" }],
    });
    expect(band.status).toBe("pending");
    expect(band.slug).toBe("raag-riot");

    expect(await discoverBands(db, bob)).toHaveLength(0);
    await expectError(getBandBySlug(db, bob, band.slug), "NOT_FOUND");
    // founders and admins can see it
    expect((await getBandBySlug(db, alice, band.slug)).status).toBe("pending");
    expect((await getBandBySlug(db, admin, band.slug)).viewer.canAdmin).toBe(true);
    await expectError(requestToJoin(db, bob, band.id), "NOT_FOUND");

    const rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === leader.userId)?.role).toBe("leader");
    expect(rows.find((r) => r.userId === alice.userId)?.role).toBe("member");
    const hist = await db.select().from(bandMembershipHistory).where(eq(bandMembershipHistory.bandId, band.id));
    expect(hist.filter((h) => h.action === "founded")).toHaveLength(2);

    // admins + the other founder were notified, the creator was not
    const notes = await db.select().from(notifications);
    expect(notes.some((n) => n.userId === admin.userId && n.category === "admin")).toBe(true);
    expect(notes.some((n) => n.userId === alice.userId && n.category === "band")).toBe(true);
    expect(notes.some((n) => n.userId === leader.userId)).toBe(false);

    await expectError(decideBand(db, alice, band.id, "approve"), "FORBIDDEN");
    await decideBand(db, admin, band.id, "approve");
    await expectError(decideBand(db, admin, band.id, "approve"), "CONFLICT");

    const found = await discoverBands(db, bob);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "Raag Riot", memberCount: 2, relation: null, activity: "quiet" });
    expect(found[0]!.openPositions).toEqual([{ role: "drummer", note: "Double pedal a plus" }]);
    expect((await discoverBands(db, leader))[0]!.relation).toBe("member");

    const audits = await db.select().from(auditLogs).where(eq(auditLogs.entityId, band.id));
    expect(audits.map((a) => a.action).sort()).toEqual(["band.approve", "band.create"]);
  });

  it("rejecting needs a reason, ends memberships and keeps the band hidden", async () => {
    const band = await createBand(db, leader, { ...base(), founderIds: [alice.userId] });
    await expectError(decideBand(db, admin, band.id, "reject"), "VALIDATION");
    await decideBand(db, admin, band.id, "reject", "Too similar to an existing band");
    expect(await discoverBands(db, bob)).toHaveLength(0);
    expect(await activeRows(band.id)).toHaveLength(0);
    expect(await listMyBands(db, leader.userId)).toHaveLength(0);
    const [row] = await db.select().from(bands).where(eq(bands.id, band.id));
    expect(row).toMatchObject({ status: "rejected", decisionReason: "Too similar to an existing band" });
  });

  it("auto-approves when approval is not required", async () => {
    await db.insert(clubSettings).values({ key: "bands", value: { requireApproval: false } });
    const band = await createBand(db, leader, base());
    expect(band.status).toBe("approved");
    expect(await discoverBands(db, bob)).toHaveLength(1);
  });

  it("rejects duplicate names case-insensitively and generates unique slugs", async () => {
    await createBand(db, leader, base("Raag Riot"));
    await expectError(createBand(db, alice, base("raag RIOT")), "CONFLICT", /already exists/);
    const other = await createBand(db, alice, base("Raag-Riot!"));
    expect(other.slug).toBe("raag-riot-2");
    const reserved = await createBand(db, bob, base("Create"));
    expect(reserved.slug).toBe("create-band");
  });

  it("validates founders, leader and input", async () => {
    const pending = await member({ status: "pending" });
    await expectError(createBand(db, leader, { ...base(), founderIds: [pending.userId] }), "VALIDATION", /active club member/);
    await expectError(createBand(db, leader, { ...base(), leaderId: bob.userId }), "VALIDATION", /founding members/);
    await expectError(createBand(db, leader, { ...base(), name: "x" }), "VALIDATION");
    await expectError(createBand(db, leader, { ...base(), logoUrl: "http://insecure.example/logo.png" }), "VALIDATION");
    // a founder other than the creator may be the leader
    const band = await createBand(db, leader, { ...base(), founderIds: [alice.userId], leaderId: alice.userId });
    const rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === alice.userId)?.role).toBe("leader");
    expect(rows.find((r) => r.userId === leader.userId)?.role).toBe("member");
  });

  it("blocks pending, suspended and removed club members", async () => {
    const pending = await member({ status: "pending" });
    const removed = await member({ status: "removed" });
    const band = await approvedBand();
    await expectError(createBand(db, pending, base("Nope")), "FORBIDDEN", /approval/);
    await expectError(requestToJoin(db, pending, band.id), "FORBIDDEN");
    await expectError(createBand(db, removed, base("Nope")), "FORBIDDEN");
    await expectError(discoverBands(db, pending), "FORBIDDEN");

    await db.insert(moderationActions).values({
      userId: alice.userId,
      type: "suspension",
      reason: "Cooling off",
      startsAt: new Date(Date.now() - 60_000),
      createdBy: admin.userId,
    });
    const suspended = await actorFor(alice.userId);
    expect(suspended.state).toBe("suspended");
    await expectError(createBand(db, suspended, base("Nope")), "FORBIDDEN", /suspended/);
    await expectError(requestToJoin(db, suspended, band.id), "FORBIDDEN", /suspended/);
    // …and nobody can pull a suspended member into a band either
    await expectError(inviteMember(db, leader, band.id, { inviteeId: alice.userId }), "CONFLICT", /not an active club member/);
    await expectError(adminAddMember(db, admin, band.id, alice.userId), "CONFLICT", /not an active club member/);
  });

  it("enforces maxBandsPerMember", async () => {
    await db.insert(clubSettings).values({ key: "bands", value: { maxBandsPerMember: 1 } });
    const first = await approvedBand("First");
    await expectError(createBand(db, leader, base("Second")), "CONFLICT", /at most 1 band/);
    // as a founder of someone else's band
    await expectError(createBand(db, alice, { ...base("Third"), founderIds: [leader.userId] }), "CONFLICT", /maximum number/);

    const other = await createBand(db, alice, base("Other"));
    await decideBand(db, admin, other.id, "approve");
    await expectError(requestToJoin(db, leader, other.id), "CONFLICT", /at most 1 band/);
    // invitation can be sent, but accepting is blocked while over the limit
    await inviteMember(db, alice, other.id, { inviteeId: leader.userId });
    const [inv] = await db.select().from(bandInvitations).where(eq(bandInvitations.inviteeId, leader.userId));
    await expectError(respondToInvitation(db, leader, inv!.id, "accept"), "CONFLICT", /at most 1 band/);

    // archived bands stop counting
    await disbandBand(db, leader, first.id);
    await respondToInvitation(db, leader, inv!.id, "accept");
    expect((await listMyBands(db, leader.userId)).map((b) => b.name)).toEqual(["Other"]);
  });

  it("enforces maxMembersPerBand", async () => {
    await db.insert(clubSettings).values({ key: "bands", value: { maxMembersPerBand: 2 } });
    await expectError(
      createBand(db, leader, { ...base(), founderIds: [alice.userId, bob.userId] }),
      "VALIDATION",
      /at most 2 members/,
    );
    const band = await approvedBand("Duo", [alice]);
    await expectError(requestToJoin(db, bob, band.id), "CONFLICT", /full/);
    await expectError(adminAddMember(db, admin, band.id, bob.userId), "CONFLICT", /full/);
  });
});

describe("join requests", () => {
  it("request → leader accepts → member, with notifications and history", async () => {
    const band = await approvedBand();
    expect(await requestToJoin(db, alice, band.id, { desiredRole: "drummer", message: "I can groove" })).toEqual({
      outcome: "requested",
    });
    expect((await discoverBands(db, alice))[0]!.relation).toBe("requested");
    const profileForLeader = await getBandBySlug(db, leader, band.slug);
    expect(profileForLeader.pendingRequests).toHaveLength(1);
    expect(profileForLeader.pendingRequests[0]).toMatchObject({ userId: alice.userId, desiredRole: "drummer" });
    // outsiders never see pending requests
    expect((await getBandBySlug(db, bob, band.slug)).pendingRequests).toHaveLength(0);
    expect((await listMyBandInbox(db, leader.userId)).requestsToDecide).toHaveLength(1);
    expect((await listMyBandInbox(db, alice.userId)).myRequests).toHaveLength(1);

    const [req] = await db.select().from(bandJoinRequests);
    await expectError(decideJoinRequest(db, bob, req!.id, "accept"), "FORBIDDEN");
    await expectError(decideJoinRequest(db, alice, req!.id, "accept"), "FORBIDDEN");
    await decideJoinRequest(db, leader, req!.id, "accept");
    await expectError(decideJoinRequest(db, leader, req!.id, "accept"), "CONFLICT", /already been handled/);

    const rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === alice.userId)).toMatchObject({ role: "member", instrument: "drummer" });
    const [after] = await db.select().from(bandJoinRequests);
    expect(after).toMatchObject({ status: "accepted", decidedBy: leader.userId });
    const hist = await db
      .select()
      .from(bandMembershipHistory)
      .where(and(eq(bandMembershipHistory.bandId, band.id), eq(bandMembershipHistory.userId, alice.userId)));
    expect(hist.map((h) => h.action)).toEqual(["joined"]);

    const notes = await db.select().from(notifications);
    expect(notes.some((n) => n.userId === leader.userId && /wants to join/.test(n.title))).toBe(true);
    expect(notes.some((n) => n.userId === alice.userId && /You're in/.test(n.title))).toBe(true);
    expect((await getBandBySlug(db, alice, band.slug)).viewer).toMatchObject({ relation: "member", canLeave: true, canManage: false });
  });

  it("rejects duplicate pending requests and requests from existing members", async () => {
    const band = await approvedBand();
    await requestToJoin(db, alice, band.id);
    await expectError(requestToJoin(db, alice, band.id), "CONFLICT", /pending request/);
    await expectError(requestToJoin(db, leader, band.id), "CONFLICT", /already a member/);
    // the database refuses a second pending row even if the app check is bypassed
    await expect(db.insert(bandJoinRequests).values({ bandId: band.id, userId: alice.userId })).rejects.toThrow();
    // and a member can never be inserted twice
    await expect(db.insert(bandMembers).values({ bandId: band.id, userId: leader.userId })).rejects.toThrow();
  });

  it("can be rejected or withdrawn, after which the member may ask again", async () => {
    const band = await approvedBand();
    await requestToJoin(db, alice, band.id);
    const [first] = await db.select().from(bandJoinRequests);
    await expectError(withdrawJoinRequest(db, bob, first!.id), "NOT_FOUND");
    await withdrawJoinRequest(db, alice, first!.id);
    await expectError(decideJoinRequest(db, leader, first!.id, "accept"), "CONFLICT");

    await requestToJoin(db, alice, band.id);
    const [second] = await db.select().from(bandJoinRequests).where(eq(bandJoinRequests.status, "pending"));
    await decideJoinRequest(db, leader, second!.id, "reject");
    expect((await activeRows(band.id)).some((r) => r.userId === alice.userId)).toBe(false);
    expect((await discoverBands(db, alice))[0]!.relation).toBeNull();
    await requestToJoin(db, alice, band.id);
  });

  it("concurrent identical requests produce exactly one pending row", async () => {
    const band = await approvedBand();
    const results = await Promise.allSettled([
      requestToJoin(db, alice, band.id),
      requestToJoin(db, alice, band.id),
      requestToJoin(db, alice, band.id),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect((r.reason as AppError).code).toBe("CONFLICT");
    expect(await db.select().from(bandJoinRequests)).toHaveLength(1);
  });
});

describe("invitations", () => {
  it("invite → accept", async () => {
    const band = await approvedBand();
    await expectError(inviteMember(db, bob, band.id, { inviteeId: alice.userId }), "FORBIDDEN");
    expect(await inviteMember(db, leader, band.id, { inviteeId: alice.userId, role: "drummer", message: "Join us" })).toEqual({
      outcome: "invited",
    });
    expect((await discoverBands(db, alice))[0]!.relation).toBe("invited");
    const inbox = await listMyBandInbox(db, alice.userId);
    expect(inbox.invitations).toHaveLength(1);
    expect(inbox.invitations[0]).toMatchObject({ bandName: "Raag Riot", inviterName: "Leela Leader" });
    const view = await getBandBySlug(db, alice, band.slug);
    expect(view.viewer.invitationId).toBe(inbox.invitations[0]!.id);

    await expectError(respondToInvitation(db, bob, inbox.invitations[0]!.id, "accept"), "NOT_FOUND");
    await respondToInvitation(db, alice, inbox.invitations[0]!.id, "accept");
    await expectError(respondToInvitation(db, alice, inbox.invitations[0]!.id, "accept"), "CONFLICT");
    expect((await activeRows(band.id)).find((r) => r.userId === alice.userId)).toMatchObject({ instrument: "drummer" });
    const notes = await db.select().from(notifications).where(eq(notifications.userId, leader.userId));
    expect(notes.some((n) => /Alice joined/.test(n.title))).toBe(true);
  });

  it("invite → reject, duplicates refused, cancel works", async () => {
    const band = await approvedBand();
    await inviteMember(db, leader, band.id, { inviteeId: alice.userId });
    await expectError(inviteMember(db, leader, band.id, { inviteeId: alice.userId }), "CONFLICT", /pending invitation/);
    await expect(
      db.insert(bandInvitations).values({ bandId: band.id, inviteeId: alice.userId, inviterId: leader.userId }),
    ).rejects.toThrow();
    await expectError(inviteMember(db, leader, band.id, { inviteeId: leader.userId }), "VALIDATION");

    const [inv] = await db.select().from(bandInvitations);
    await respondToInvitation(db, alice, inv!.id, "reject");
    expect((await activeRows(band.id)).some((r) => r.userId === alice.userId)).toBe(false);

    // a fresh invite is allowed after a rejection, and the leader can cancel it
    await inviteMember(db, leader, band.id, { inviteeId: alice.userId });
    const [again] = await db.select().from(bandInvitations).where(eq(bandInvitations.status, "pending"));
    await expectError(cancelInvitation(db, alice, again!.id), "FORBIDDEN");
    await cancelInvitation(db, leader, again!.id);
    await expectError(respondToInvitation(db, alice, again!.id, "accept"), "CONFLICT");

    // already a member → cannot be invited
    await adminAddMember(db, admin, band.id, alice.userId);
    await expectError(inviteMember(db, leader, band.id, { inviteeId: alice.userId }), "CONFLICT", /already a member/);
  });

  it("inviting someone who already asked accepts their request", async () => {
    const band = await approvedBand();
    await requestToJoin(db, alice, band.id, { desiredRole: "drummer" });
    expect(await inviteMember(db, leader, band.id, { inviteeId: alice.userId })).toEqual({ outcome: "joined" });
    expect((await activeRows(band.id)).some((r) => r.userId === alice.userId)).toBe(true);
    const [req] = await db.select().from(bandJoinRequests);
    expect(req!.status).toBe("accepted");
    expect(await db.select().from(bandInvitations)).toHaveLength(0);
  });

  it("requesting to join a band that already invited you accepts the invitation", async () => {
    const band = await approvedBand();
    await inviteMember(db, leader, band.id, { inviteeId: alice.userId });
    expect(await requestToJoin(db, alice, band.id)).toEqual({ outcome: "joined" });
    const [inv] = await db.select().from(bandInvitations);
    expect(inv!.status).toBe("accepted");
    expect(await db.select().from(bandJoinRequests)).toHaveLength(0);
    expect((await activeRows(band.id)).filter((r) => r.userId === alice.userId)).toHaveLength(1);
  });

  it("an invitation cannot be accepted once the invitee is no longer an active member", async () => {
    const band = await approvedBand();
    await inviteMember(db, leader, band.id, { inviteeId: alice.userId });
    const [inv] = await db.select().from(bandInvitations);
    await db.insert(moderationActions).values({ userId: alice.userId, type: "suspension", reason: "x-reason", startsAt: new Date(Date.now() - 60_000), createdBy: admin.userId });
    await expectError(respondToInvitation(db, await actorFor(alice.userId), inv!.id, "accept"), "FORBIDDEN");
    // stale actor object (suspension happened mid-session): the service re-reads state
    await expectError(respondToInvitation(db, alice, inv!.id, "accept"), "CONFLICT", /not an active club member/);
  });

  it("searches invitable members", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    await member({ name: "Pending Pat", status: "pending" });
    const carol = await member({ name: "Carol" });
    await inviteMember(db, leader, band.id, { inviteeId: carol.userId });
    const names = (await searchInvitableMembers(db, leader, band.id, "")).map((m) => m.displayName);
    expect(names).toContain("Bob");
    expect(names).not.toContain("Alice"); // already in the band
    expect(names).not.toContain("Carol"); // already invited
    expect(names).not.toContain("Pending Pat");
    expect(names).not.toContain("Leela Leader");
    expect((await searchInvitableMembers(db, leader, band.id, "bo")).map((m) => m.displayName)).toEqual(["Bob"]);
    await expectError(searchInvitableMembers(db, bob, band.id, ""), "FORBIDDEN");
  });
});

describe("leaving, leadership and removal", () => {
  it("leaving keeps the history row and the band's bookings", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    const room = await defaultRoom();
    const start = new Date(Date.now() + 86_400_000);
    await db.insert(bookings).values({
      roomId: room.id,
      title: "Riot rehearsal",
      type: "band",
      bandId: band.id,
      requestedBy: alice.userId,
      createdBy: alice.userId,
      startsAt: start,
      endsAt: new Date(start.getTime() + 3_600_000),
    });
    expect(await getBandBookingHistory(db, alice, band.id)).toHaveLength(1);
    await expectError(getBandBookingHistory(db, bob, band.id), "FORBIDDEN");

    await leaveBand(db, alice, band.id);
    await expectError(leaveBand(db, alice, band.id), "CONFLICT", /not a member/);

    const all = await db.select().from(bandMembers).where(eq(bandMembers.userId, alice.userId));
    expect(all).toHaveLength(1);
    expect(all[0]!.leftAt).toBeInstanceOf(Date);
    const hist = await db
      .select()
      .from(bandMembershipHistory)
      .where(eq(bandMembershipHistory.userId, alice.userId))
      .orderBy(bandMembershipHistory.createdAt);
    expect(hist.map((h) => h.action)).toEqual(["founded", "left"]);
    const kept = await db.select().from(bookings).where(eq(bookings.bandId, band.id));
    expect(kept).toHaveLength(1);
    expect(kept[0]!.requestedBy).toBe(alice.userId);
    // the band still sees the session; the ex-member no longer has insider access
    expect(await getBandBookingHistory(db, leader, band.id)).toHaveLength(1);
    await expectError(getBandBookingHistory(db, alice, band.id), "FORBIDDEN");
    expect((await getBandBySlug(db, leader, band.slug)).upcomingSessions).toHaveLength(1);

    // rejoining creates a second membership row; the first stays as history
    await requestToJoin(db, alice, band.id);
    const [req] = await db.select().from(bandJoinRequests).where(eq(bandJoinRequests.status, "pending"));
    await decideJoinRequest(db, leader, req!.id, "accept");
    expect(await db.select().from(bandMembers).where(eq(bandMembers.userId, alice.userId))).toHaveLength(2);
  });

  it("the last leader cannot leave while members remain; transfer then leave works", async () => {
    const band = await approvedBand("Raag Riot", [alice, bob]);
    expect((await getBandBySlug(db, leader, band.slug)).viewer).toMatchObject({ canLeave: false, mustTransferToLeave: true });
    await expectError(leaveBand(db, leader, band.id), "CONFLICT", /Transfer leadership/);

    await expectError(transferLeadership(db, alice, band.id, bob.userId), "FORBIDDEN");
    const outsider = await member({ name: "Outsider" });
    await expectError(transferLeadership(db, leader, band.id, outsider.userId), "CONFLICT", /current member/);
    await expectError(transferLeadership(db, leader, band.id, leader.userId), "VALIDATION");

    await transferLeadership(db, leader, band.id, alice.userId);
    const rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === alice.userId)?.role).toBe("leader");
    expect(rows.find((r) => r.userId === leader.userId)?.role).toBe("co_leader");
    expect(rows.filter((r) => r.role === "leader")).toHaveLength(1);

    await leaveBand(db, leader, band.id);
    expect((await activeRows(band.id)).map((r) => r.userId).sort()).toEqual([alice.userId, bob.userId].sort());
    const hist = await db.select().from(bandMembershipHistory).where(eq(bandMembershipHistory.bandId, band.id));
    expect(hist.some((h) => h.action === "leadership_transferred" && h.userId === alice.userId)).toBe(true);
  });

  it("a sole member must disband explicitly", async () => {
    const band = await approvedBand("Solo Act");
    await expectError(leaveBand(db, leader, band.id), "CONFLICT", /Disband/);
    await disbandBand(db, leader, band.id);
    const [row] = await db.select().from(bands).where(eq(bands.id, band.id));
    expect(row!.status).toBe("archived");
    expect(row!.archivedAt).toBeInstanceOf(Date);
    expect(await activeRows(band.id)).toHaveLength(0);
    expect(await discoverBands(db, bob)).toHaveLength(0);
  });

  it("only the leader can disband", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    await changeMemberRole(db, leader, band.id, alice.userId, "co_leader");
    await expectError(disbandBand(db, alice, band.id), "FORBIDDEN");
    await expectError(disbandBand(db, bob, band.id), "FORBIDDEN");
  });

  it("role hierarchy: co-leaders cannot remove leaders or other co-leaders; members cannot manage", async () => {
    const carol = await member({ name: "Carol" });
    const band = await approvedBand("Raag Riot", [alice, bob, carol]);
    await expectError(changeMemberRole(db, alice, band.id, bob.userId, "co_leader"), "FORBIDDEN");
    await changeMemberRole(db, leader, band.id, alice.userId, "co_leader");
    await changeMemberRole(db, leader, band.id, carol.userId, "co_leader");

    await expectError(removeMember(db, alice, band.id, leader.userId), "FORBIDDEN", /leader can't be removed/);
    await expectError(removeMember(db, alice, band.id, carol.userId), "FORBIDDEN", /regular members/);
    await expectError(removeMember(db, alice, band.id, alice.userId), "VALIDATION");
    await expectError(removeMember(db, leader, band.id, leader.userId), "VALIDATION");
    await expectError(changeMemberRole(db, leader, band.id, leader.userId, "member"), "VALIDATION");

    // plain members cannot manage anything
    await expectError(removeMember(db, bob, band.id, alice.userId), "FORBIDDEN");
    await expectError(updateBand(db, bob, band.id, { tagline: "hijacked" }), "FORBIDDEN");
    await expectError(setOpenPositions(db, bob, band.id, [{ role: "vocalist" }]), "FORBIDDEN");
    await expectError(inviteMember(db, bob, band.id, { inviteeId: (await member()).userId }), "FORBIDDEN");
    await expectError(transferLeadership(db, bob, band.id, bob.userId), "FORBIDDEN");

    // a co-leader can remove a regular member; the leader can remove a co-leader
    await removeMember(db, alice, band.id, bob.userId);
    await removeMember(db, leader, band.id, carol.userId);
    const rows = await activeRows(band.id);
    expect(rows.map((r) => r.userId).sort()).toEqual([leader.userId, alice.userId].sort());
    const removed = await db.select().from(bandMembershipHistory).where(eq(bandMembershipHistory.action, "removed"));
    expect(removed).toHaveLength(2);
    // removed members keep their row (left_at set), nothing is deleted
    expect(await db.select().from(bandMembers).where(eq(bandMembers.bandId, band.id))).toHaveLength(4);
  });

  it("leaders edit band info and open positions", async () => {
    const band = await approvedBand();
    await updateBand(db, leader, band.id, {
      tagline: "Riffs & ragas",
      rehearsalInfo: "Tue/Thu 6pm",
      instagramUrl: "https://instagram.com/raagriot",
      secondaryGenres: ["Rock", "Metal", "Metal"],
      accentColor: "#ff6b4a",
    });
    await expectError(updateBand(db, leader, band.id, { youtubeUrl: "javascript:alert(1)" }), "VALIDATION");
    await expectError(updateBand(db, leader, band.id, { accentColor: "red" }), "VALIDATION");
    await setOpenPositions(db, leader, band.id, [{ role: "drummer" }, { role: "bassist", note: "5-string" }]);
    await expectError(setOpenPositions(db, leader, band.id, [{ role: "drummer" }, { role: "drummer" }]), "VALIDATION");

    const view = await getBandBySlug(db, bob, band.slug);
    expect(view).toMatchObject({
      tagline: "Riffs & ragas",
      rehearsalInfo: "Tue/Thu 6pm",
      instagramUrl: "https://instagram.com/raagriot",
      secondaryGenres: ["Metal"],
      accentColor: "#ff6b4a",
    });
    expect(view.openPositions.map((p) => p.role)).toEqual(["drummer", "bassist"]);
    expect(view.viewer).toMatchObject({ canRequest: true, canManage: false, relation: null });
    expect(view.history).toHaveLength(0); // outsiders don't get the membership trail

    expect(await discoverBands(db, bob, { role: "bassist" })).toHaveLength(1);
    expect(await discoverBands(db, bob, { role: "vocalist" })).toHaveLength(0);
    expect(await discoverBands(db, bob, { openOnly: true })).toHaveLength(1);
    expect(await discoverBands(db, bob, { genre: "metal" })).toHaveLength(1);
    expect(await discoverBands(db, bob, { genre: "Jazz" })).toHaveLength(0);
    expect(await discoverBands(db, bob, { q: "riot" })).toHaveLength(1);
    expect(await discoverBands(db, bob, { q: "100%" })).toHaveLength(0);
  });

  it("the database refuses to leave a band leaderless (deferred trigger)", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    // Bypass the service entirely: demote the only leader with raw SQL.
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE band_members SET role = 'member' WHERE band_id = ${band.id} AND user_id = ${leader.userId}`,
        );
      }),
    ).rejects.toThrow();
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE band_members SET left_at = now() WHERE band_id = ${band.id} AND user_id = ${leader.userId}`,
        );
      }),
    ).rejects.toThrow();
    const rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === leader.userId)?.role).toBe("leader");

    // …while swapping leaders inside one transaction is fine (checked at commit).
    await db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE band_members SET role = 'member' WHERE band_id = ${band.id} AND user_id = ${leader.userId}`);
      await tx.execute(sql`UPDATE band_members SET role = 'leader' WHERE band_id = ${band.id} AND user_id = ${alice.userId}`);
    });
    expect((await activeRows(band.id)).find((r) => r.userId === alice.userId)?.role).toBe("leader");
  });
});

describe("admin band management", () => {
  it("suspending hides the band and blocks join requests; reactivating restores it", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    await expectError(suspendBand(db, leader, band.id, "self-suspend"), "FORBIDDEN");
    await expectError(suspendBand(db, admin, band.id, ""), "VALIDATION");
    await suspendBand(db, admin, band.id, "Repeated no-shows");

    expect(await discoverBands(db, bob)).toHaveLength(0);
    await expectError(requestToJoin(db, bob, band.id), "CONFLICT", /isn't accepting/);
    await expectError(getBandBySlug(db, bob, band.slug), "NOT_FOUND");
    await expectError(inviteMember(db, leader, band.id, { inviteeId: bob.userId }), "CONFLICT");
    // members still see their band, flagged as suspended
    const view = await getBandBySlug(db, alice, band.slug);
    expect(view).toMatchObject({ status: "suspended", decisionReason: "Repeated no-shows" });
    expect(view.viewer.canBook).toBe(false);
    expect((await listMyBands(db, alice.userId))[0]!.status).toBe("suspended");

    await reactivateBand(db, admin, band.id);
    await expectError(reactivateBand(db, admin, band.id), "CONFLICT");
    expect(await discoverBands(db, bob)).toHaveLength(1);
    await requestToJoin(db, bob, band.id);
  });

  it("archiving ends memberships, expires pending requests and keeps records", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    const carol = await member({ name: "Carol" });
    await requestToJoin(db, bob, band.id);
    await inviteMember(db, leader, band.id, { inviteeId: carol.userId });

    await expectError(archiveBand(db, leader, band.id, "nope nope"), "FORBIDDEN");
    await archiveBand(db, admin, band.id, "Graduated batch");
    await expectError(archiveBand(db, admin, band.id, "Graduated batch"), "CONFLICT");

    expect(await activeRows(band.id)).toHaveLength(0);
    const all = await db.select().from(bandMembers).where(eq(bandMembers.bandId, band.id));
    expect(all).toHaveLength(2);
    expect(all.every((m) => m.leftAt !== null)).toBe(true);
    const hist = await db.select().from(bandMembershipHistory).where(eq(bandMembershipHistory.bandId, band.id));
    expect(hist.filter((h) => h.action === "left")).toHaveLength(2);
    expect((await db.select().from(bandJoinRequests))[0]!.status).toBe("expired");
    expect((await db.select().from(bandInvitations))[0]!.status).toBe("expired");
    expect(await listMyBands(db, leader.userId)).toHaveLength(0);
    expect((await listMyBandInbox(db, carol.userId)).invitations).toHaveLength(0);
    await expectError(getBandBySlug(db, leader, band.slug), "NOT_FOUND");
    await expectError(requestToJoin(db, bob, band.id), "NOT_FOUND");

    const list = await listBandsAdmin(db, admin, { status: "archived" });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Raag Riot", memberCount: 0, decisionReason: "Graduated batch" });
    const audits = await db.select().from(auditLogs).where(eq(auditLogs.action, "band.archive"));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(admin.userId);
  });

  it("admins change leaders and manage membership", async () => {
    const band = await approvedBand("Raag Riot", [alice]);
    await expectError(adminChangeLeader(db, leader, band.id, alice.userId), "FORBIDDEN");
    await expectError(adminChangeLeader(db, admin, band.id, bob.userId), "CONFLICT", /current member/);
    await expectError(adminRemoveMember(db, admin, band.id, leader.userId), "CONFLICT", /Change the band leader/);

    await adminChangeLeader(db, admin, band.id, alice.userId);
    let rows = await activeRows(band.id);
    expect(rows.find((r) => r.userId === alice.userId)?.role).toBe("leader");
    expect(rows.find((r) => r.userId === leader.userId)?.role).toBe("co_leader");

    await adminAddMember(db, admin, band.id, bob.userId);
    await expectError(adminAddMember(db, admin, band.id, bob.userId), "CONFLICT", /already a member/);
    await adminRemoveMember(db, admin, band.id, leader.userId, "Inactive for a semester");
    rows = await activeRows(band.id);
    expect(rows.map((r) => r.userId).sort()).toEqual([alice.userId, bob.userId].sort());

    const list = await listBandsAdmin(db, admin);
    expect(list[0]).toMatchObject({ memberCount: 2, bookingCount: 0 });
    expect(list[0]!.leaders.map((l) => l.userId)).toEqual([alice.userId]);
    await expectError(listBandsAdmin(db, leader), "FORBIDDEN");

    const actions = (await db.select().from(auditLogs).where(eq(auditLogs.entityId, band.id))).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(["band.change_leader", "band.admin_add_member", "band.admin_remove_member"]),
    );
  });

  it("a moderator without bands.manage cannot administer bands", async () => {
    const mod = await member({ role: "moderator" });
    const band = await createBand(db, leader, base());
    await expectError(decideBand(db, mod, band.id, "approve"), "FORBIDDEN");
    await expectError(listBandsAdmin(db, mod), "FORBIDDEN");
  });
});

describe("queries", () => {
  it("lists my bands with role and members, including pending ones", async () => {
    const pendingBand = await createBand(db, leader, { ...base("Pending Project"), founderIds: [alice.userId] });
    await approvedBand("Approved Act");
    const mine = await listMyBands(db, leader.userId);
    expect(mine.map((b) => [b.name, b.status, b.role])).toEqual([
      ["Approved Act", "approved", "leader"],
      ["Pending Project", "pending", "leader"],
    ]);
    const aliceBands = await listMyBands(db, alice.userId);
    expect(aliceBands).toHaveLength(1);
    expect(aliceBands[0]).toMatchObject({ id: pendingBand.id, role: "member", memberCount: 2 });
    expect(await listMyBands(db, bob.userId)).toHaveLength(0);
  });

  it("sorts discovery and never exposes unknown ids", async () => {
    const a = await approvedBand("Alpha");
    const z = await createBand(db, alice, base("Zulu"));
    await decideBand(db, admin, z.id, "approve");
    await adminAddMember(db, admin, z.id, bob.userId);
    expect((await discoverBands(db, bob, { sort: "name" })).map((b) => b.name)).toEqual(["Alpha", "Zulu"]);
    expect((await discoverBands(db, bob, { sort: "members" })).map((b) => b.name)).toEqual(["Zulu", "Alpha"]);
    expect((await discoverBands(db, bob, { sort: "recent" })).map((b) => b.name)).toEqual(["Zulu", "Alpha"]);
    await expectError(requestToJoin(db, bob, "not-a-uuid"), "NOT_FOUND");
    await expectError(requestToJoin(db, bob, "00000000-0000-4000-8000-000000000000"), "NOT_FOUND");
    await expectError(getBandBySlug(db, bob, "missing"), "NOT_FOUND");
    expect(a.slug).toBe("alpha");
  });

  it("a brand-new user with no profile cannot use bands at all", async () => {
    const bare = await actorFor(await createUser({ bare: true }));
    await expectError(discoverBands(db, bare), "FORBIDDEN");
    await expectError(createBand(db, bare, base()), "FORBIDDEN");
  });
});
