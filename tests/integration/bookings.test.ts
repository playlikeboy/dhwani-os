import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  bandActivities,
  bandMembers,
  bands,
  bookingAttendance,
  bookingEvents,
  bookingParticipants,
  bookings,
  clubMemberships,
  clubSettings,
  auditLogs,
  memberActivities,
  moderationActions,
  notifications,
  roomBlocks,
  userProfiles,
  roomOpenOverrides,
} from "@/db/schema";
import { DEFAULT_SETTINGS, type Settings } from "@/lib/settings-schema";
import { addDays, fromLocal, parseHm, weekdayOf } from "@/lib/time";
import type { Actor } from "@/server/actor";
import { AppError, pgCode, type ErrorCode } from "@/server/errors";
import {
  cancelBooking,
  checkIn,
  checkInByCode,
  createBooking,
  decideBooking,
  finalizePastBookings,
  getBookingContext,
  getBookingDetail,
  getNextAvailable,
  getRoomStatusNow,
  getSchedule,
  listBookingsAdmin,
  listMyBookings,
  markCompleted,
  markNoShow,
  modifyBooking,
  setAttendance,
} from "@/server/services/bookings";
import { actorFor, closeDb, createUser, db, defaultRoom, member, resetDb } from "../helpers";

// Fixed clock: Monday 4 Jan 2027, 10:00 IST.
const MON = "2027-01-04";
const TUE = addDays(MON, 1);
const WED = addDays(MON, 2);
const FRI = addDays(MON, 4);
const SAT = addDays(MON, 5);
const SUN = addDays(MON, 6);
const at = (d: string, hm: string) => fromLocal(d, parseHm(hm));
const NOW = at(MON, "10:00");

async function expectErr(p: Promise<unknown>, code: ErrorCode, match?: RegExp) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (match) expect((e as AppError).message).toMatch(match);
    return e as AppError;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}

async function setBooking(patch: Partial<Settings["booking"]>) {
  const value = { ...DEFAULT_SETTINGS.booking, ...patch };
  await db
    .insert(clubSettings)
    .values({ key: "booking", value })
    .onConflictDoUpdate({ target: clubSettings.key, set: { value } });
}

function book(actor: Actor, date: string, start: string, end: string, extra: Record<string, unknown> = {}, now = NOW) {
  const endDate = parseHm(end) <= parseHm(start) ? addDays(date, 1) : date;
  return createBooking(
    db,
    actor,
    { title: "Evening jam", type: "individual", startsAt: at(date, start).toISOString(), endsAt: at(endDate, end).toISOString(), ...extra },
    now,
  );
}

async function makeBand(leaderId: string, memberIds: string[] = [], status: "approved" | "pending" | "suspended" = "approved") {
  return db.transaction(async (tx) => {
    const slug = `band-${Math.random().toString(36).slice(2, 8)}`;
    const [band] = await tx
      .insert(bands)
      .values({ name: slug, slug, description: "Test band", primaryGenre: "Rock", status, createdBy: leaderId })
      .returning();
    await tx.insert(bandMembers).values([
      { bandId: band!.id, userId: leaderId, role: "leader" as const },
      ...memberIds.map((userId) => ({ bandId: band!.id, userId, role: "member" as const })),
    ]);
    return band!;
  });
}

async function restrict(userId: string, type: "suspension" | "room_ban", adminId: string, endsAt: Date | null = null) {
  // Explicit start in the past: avoids µs-vs-ms clock truncation races with loadActor().
  await db
    .insert(moderationActions)
    .values({ userId, type, reason: "Test restriction", createdBy: adminId, endsAt, startsAt: new Date(Date.now() - 60_000) });
}

let admin: Actor;
let alice: Actor;
let bob: Actor;

beforeEach(async () => {
  await resetDb();
  admin = await member({ role: "admin", name: "Admin" });
  alice = await member({ name: "Alice" });
  bob = await member({ name: "Bob" });
});
afterAll(closeDb);

describe("creating bookings", () => {
  it("fixture clock is a Monday", () => {
    expect(weekdayOf(MON)).toBe(1);
    expect(weekdayOf(SAT)).toBe(6);
  });

  it("books an individual session and adds the requester as participant", async () => {
    const b = await book(alice, MON, "18:00", "19:00", { participantIds: [bob.userId], notes: "Bring capo" });
    expect(b.status).toBe("confirmed");
    expect(b.type).toBe("individual");
    expect(b.requestedBy).toBe(alice.userId);
    const parts = await db.select().from(bookingParticipants).where(eq(bookingParticipants.bookingId, b.id));
    expect(parts.map((p) => p.userId).sort()).toEqual([alice.userId, bob.userId].sort());
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => e.action)).toEqual(["created"]);
    // Bob is told, Alice (the actor) is not.
    const notes = await db.select().from(notifications);
    expect(notes.map((n) => n.userId)).toEqual([bob.userId]);
  });

  it("books a band session with the band line-up as default participants", async () => {
    const band = await makeBand(alice.userId, [bob.userId]);
    const b = await book(alice, MON, "19:00", "21:00", { type: "band", bandId: band.id, title: "Set rehearsal" });
    expect(b.bandId).toBe(band.id);
    const parts = await db.select().from(bookingParticipants).where(eq(bookingParticipants.bookingId, b.id));
    expect(parts).toHaveLength(2);
  });

  it("rejects band bookings by non-members and for unapproved bands", async () => {
    const band = await makeBand(alice.userId);
    await expectErr(book(bob, MON, "19:00", "20:00", { type: "band", bandId: band.id }), "FORBIDDEN", /not a member/);
    const pending = await makeBand(alice.userId, [], "pending");
    await expectErr(book(alice, MON, "19:00", "20:00", { type: "band", bandId: pending.id }), "FORBIDDEN", /approved bands/);
    await expectErr(book(alice, MON, "19:00", "20:00", { type: "band" }), "VALIDATION");
  });

  it("only approved, unrestricted members can book", async () => {
    const pending = await member({ status: "pending" });
    const removed = await member({ status: "removed" });
    const rejected = await member({ status: "rejected" });
    const bare = await actorFor(await createUser({ bare: true }));
    for (const a of [pending, removed, rejected, bare]) {
      await expectErr(book(a, MON, "18:00", "19:00"), "FORBIDDEN");
    }
    const suspendedId = await createUser();
    await restrict(suspendedId, "suspension", admin.userId);
    await expectErr(book(await actorFor(suspendedId), MON, "18:00", "19:00"), "FORBIDDEN", /suspended/);
    // A stale Actor loaded before the suspension is still refused (re-checked in the transaction).
    const staleId = await createUser();
    const stale = await actorFor(staleId);
    await restrict(staleId, "suspension", admin.userId);
    await expectErr(book(stale, MON, "18:00", "19:00"), "FORBIDDEN", /not active/);

    const bannedId = await createUser();
    await restrict(bannedId, "room_ban", admin.userId, new Date(Date.now() + 14 * 86_400_000));
    const banned = await actorFor(bannedId);
    expect(banned.state).toBe("active"); // still a club member…
    await expectErr(book(banned, MON, "18:00", "19:00"), "FORBIDDEN", /room access is revoked/); // …but no room.
    expect(await db.select().from(bookings)).toHaveLength(0);
  });

  it("never lets outsiders in as participants", async () => {
    const pending = await member({ status: "pending" });
    const removed = await member({ status: "removed" });
    const suspendedId = await createUser();
    await restrict(suspendedId, "suspension", admin.userId);
    for (const id of [pending.userId, removed.userId, suspendedId, "no-such-user"]) {
      await expectErr(book(alice, MON, "18:00", "19:00", { participantIds: [id] }), "VALIDATION", /active club members/);
    }
    // A room-banned member cannot book, but may still attend someone else's session.
    const bannedId = await createUser();
    await restrict(bannedId, "room_ban", admin.userId);
    await expect(book(alice, MON, "18:00", "19:00", { participantIds: [bannedId] })).resolves.toBeTruthy();
  });

  it("enforces participant cap from settings and room capacity", async () => {
    await setBooking({ maxParticipants: 2 });
    const carol = await member();
    await expectErr(book(alice, MON, "18:00", "19:00", { participantIds: [bob.userId, carol.userId] }), "VALIDATION", /at most 2/);
  });

  it("rejects members trying admin-only options", async () => {
    await expectErr(book(alice, MON, "18:00", "19:00", { onBehalfOf: bob.userId }), "FORBIDDEN");
    await expectErr(book(alice, MON, "12:00", "13:00", { override: true }), "FORBIDDEN");
  });
});

describe("availability rules", () => {
  it("rejects weekday class hours and sessions spilling into them", async () => {
    await expectErr(book(alice, TUE, "10:00", "11:00"), "VALIDATION", /not open/);
    await expectErr(book(alice, TUE, "07:30", "08:30"), "VALIDATION", /not open/);
    await expectErr(book(alice, TUE, "17:00", "18:00"), "VALIDATION", /not open/);
  });

  it("accepts weekday mornings/evenings and weekend midday", async () => {
    await expect(book(alice, TUE, "06:00", "08:00")).resolves.toBeTruthy();
    await expect(book(alice, TUE, "17:30", "19:00")).resolves.toBeTruthy();
    await expect(book(bob, SAT, "12:00", "14:00")).resolves.toBeTruthy();
    await expect(book(bob, SUN, "13:00", "15:30")).resolves.toBeTruthy();
  });

  it("accepts a midnight-crossing booking and rejects one spilling past 08:00", async () => {
    const b = await book(alice, MON, "23:00", "01:00");
    expect(b.startsAt.toISOString()).toBe(at(MON, "23:00").toISOString());
    expect(b.endsAt.toISOString()).toBe(at(TUE, "01:00").toISOString());
    await expect(book(bob, FRI, "22:30", "01:00")).resolves.toBeTruthy();
    // Sunday 23:00 → Monday 09:00 would cross the weekday 08:00 closing time.
    await setBooking({ maxDurationMinutes: 720 });
    await expectErr(
      createBooking(db, bob, { title: "Too long", type: "individual", startsAt: at(SUN, "23:00"), endsAt: at(addDays(SUN, 1), "09:00") }, NOW),
      "VALIDATION",
      /not open/,
    );
    await expect(
      createBooking(db, bob, { title: "All-nighter", type: "individual", startsAt: at(SUN, "23:00"), endsAt: at(addDays(SUN, 1), "07:00") }, NOW),
    ).resolves.toBeTruthy();
  });

  it("enforces duration bounds and slot alignment", async () => {
    await expectErr(book(alice, MON, "18:00", "22:00"), "VALIDATION", /at most 180/);
    await setBooking({ minDurationMinutes: 60 });
    await expectErr(book(alice, MON, "18:00", "18:30"), "VALIDATION", /at least 60/);
    await expectErr(book(alice, MON, "18:10", "19:10"), "VALIDATION", /30-minute steps/);
    await expectErr(book(alice, MON, "18:00", "19:15"), "VALIDATION", /30-minute steps/);
  });

  it("enforces minimum notice and the advance window", async () => {
    const lateNow = at(MON, "17:45");
    await expectErr(book(alice, MON, "18:00", "19:00", {}, lateNow), "VALIDATION", /at least 30 minutes ahead/);
    await expect(book(alice, MON, "18:30", "19:30", {}, lateNow)).resolves.toBeTruthy();
    await expectErr(book(alice, MON, "06:00", "07:00"), "VALIDATION"); // already in the past
    await expectErr(book(alice, addDays(MON, 15), "18:00", "19:00"), "VALIDATION", /up to 14 days/);
    await expect(book(alice, addDays(MON, 14), "18:00", "19:00")).resolves.toBeTruthy();
  });

  it("room blocks prevent booking", async () => {
    const room = await defaultRoom();
    await db.insert(roomBlocks).values({
      roomId: room.id,
      startsAt: at(MON, "18:00"),
      endsAt: at(MON, "20:00"),
      reason: "Drum kit repair",
      createdBy: admin.userId,
    });
    await expectErr(book(alice, MON, "19:00", "20:00"), "CONFLICT", /Drum kit repair/);
    await expect(book(alice, MON, "20:00", "21:00")).resolves.toBeTruthy();
  });
});

describe("conflicts and concurrency", () => {
  it("rejects overlapping bookings but allows back-to-back ones", async () => {
    await book(alice, MON, "18:00", "19:00");
    await expectErr(book(bob, MON, "18:30", "19:30"), "CONFLICT", /already booked/);
    await expectErr(book(bob, MON, "17:30", "18:30"), "CONFLICT");
    await expectErr(book(bob, MON, "18:00", "19:00"), "CONFLICT");
    await expect(book(bob, MON, "19:00", "20:00")).resolves.toBeTruthy();
  });

  it("enforces the buffer between sessions", async () => {
    await setBooking({ bufferMinutes: 30 });
    await book(alice, MON, "18:00", "19:00");
    await expectErr(book(bob, MON, "19:00", "20:00"), "CONFLICT", /30-minute gap/);
    await expect(book(bob, MON, "19:30", "20:30")).resolves.toBeTruthy();
  });

  it("lets exactly one of many simultaneous requests win", async () => {
    const actors = await Promise.all(Array.from({ length: 8 }, () => member()));
    const results = await Promise.allSettled(actors.map((a) => book(a, MON, "20:00", "21:00")));
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(7);
    for (const l of lost) {
      expect(l.reason).toBeInstanceOf(AppError);
      expect((l.reason as AppError).code).toBe("CONFLICT");
    }
    const rows = await db.select().from(bookings);
    expect(rows).toHaveLength(1);
  });

  it("simultaneous overlapping (not identical) requests cannot both succeed", async () => {
    const actors = await Promise.all(Array.from({ length: 6 }, () => member()));
    const slots: Array<[string, string]> = [
      ["20:00", "21:00"],
      ["20:30", "21:30"],
      ["21:00", "22:00"],
      ["20:00", "22:00"],
      ["21:30", "22:30"],
      ["19:30", "20:30"],
    ];
    await Promise.allSettled(actors.map((a, i) => book(a, MON, slots[i]![0], slots[i]![1])));
    const rows = await db.select().from(bookings).where(eq(bookings.status, "confirmed"));
    expect(rows.length).toBeGreaterThan(0);
    for (const a of rows) for (const b of rows) {
      if (a.id !== b.id) expect(a.startsAt < b.endsAt && b.startsAt < a.endsAt).toBe(false);
    }
  });

  it("the database itself refuses overlapping live bookings", async () => {
    const room = await defaultRoom();
    const base = { roomId: room.id, title: "raw", type: "individual" as const, requestedBy: alice.userId, createdBy: alice.userId };
    await db.insert(bookings).values({ ...base, startsAt: at(MON, "18:00"), endsAt: at(MON, "19:00"), status: "confirmed" });
    const err = await db
      .insert(bookings)
      .values({ ...base, startsAt: at(MON, "18:30"), endsAt: at(MON, "19:30"), status: "pending" })
      .then(() => null, (e: unknown) => e);
    expect(pgCode(err)).toBe("23P01");
    // Cancelled rows don't block the slot.
    await db.insert(bookings).values({ ...base, startsAt: at(MON, "18:30"), endsAt: at(MON, "19:30"), status: "cancelled" });
    // And history can't be hard-deleted.
    const del = await db.delete(bookings).then(() => null, (e: unknown) => e);
    expect(del).not.toBeNull();
  });
});

describe("limits", () => {
  it("enforces the daily limit per requester (IST day)", async () => {
    await book(alice, SAT, "09:00", "10:00");
    await book(alice, SAT, "11:00", "12:00");
    await expectErr(book(alice, SAT, "14:00", "15:00"), "CONFLICT", /Daily limit/);
    // Another member and another day are unaffected.
    await expect(book(bob, SAT, "14:00", "15:00")).resolves.toBeTruthy();
    await expect(book(alice, SUN, "14:00", "15:00")).resolves.toBeTruthy();
  });

  it("counts a 00:30 IST booking on its local day, not the UTC day", async () => {
    await setBooking({ dailyLimit: 1 });
    await book(alice, SAT, "00:30", "01:30"); // 19:00 UTC Friday
    await expectErr(book(alice, SAT, "20:00", "21:00"), "CONFLICT", /Daily limit/);
    await expect(book(alice, FRI, "20:00", "21:00")).resolves.toBeTruthy();
  });

  it("enforces the weekly limit (Mon–Sun) and frees quota on cancel", async () => {
    await setBooking({ weeklyLimit: 3, cancellationCutoffMinutes: 0 });
    const first = await book(alice, MON, "18:00", "19:00");
    await book(alice, TUE, "18:00", "19:00");
    await book(alice, WED, "18:00", "19:00");
    await expectErr(book(alice, SAT, "18:00", "19:00"), "CONFLICT", /Weekly limit/);
    await expect(book(alice, addDays(MON, 7), "18:00", "19:00")).resolves.toBeTruthy(); // next week
    await cancelBooking(db, alice, first.id, null, NOW);
    await expect(book(alice, SAT, "18:00", "19:00")).resolves.toBeTruthy();
  });

  it("reports remaining quota in the booking context", async () => {
    await book(alice, SAT, "09:00", "10:00");
    const ctx = await getBookingContext(db, alice, SAT, NOW);
    expect(ctx.quota).toMatchObject({ dailyUsed: 1, dailyRemaining: 1, weeklyUsed: 1, weeklyRemaining: 5 });
    expect(ctx.canBook).toBe(true);
    expect(ctx.rooms[0]).not.toHaveProperty("checkInCode");
    expect(ctx.windows.length).toBeGreaterThan(0);
  });
});

describe("approval flow", () => {
  beforeEach(() => setBooking({ requireApproval: true }));

  it("creates pending bookings, notifies admins, and approves", async () => {
    const b = await book(alice, MON, "18:00", "19:00");
    expect(b.status).toBe("pending");
    const adminNotes = await db.select().from(notifications).where(eq(notifications.userId, admin.userId));
    expect(adminNotes.map((n) => n.title)).toContain("Booking needs approval");
    // A pending booking still holds the slot.
    await expectErr(book(bob, MON, "18:00", "19:00"), "CONFLICT");

    await expectErr(decideBooking(db, alice, b.id, "approve", null, NOW), "FORBIDDEN");
    const approved = await decideBooking(db, admin, b.id, "approve", null, NOW);
    expect(approved.status).toBe("confirmed");
    expect(approved.decidedBy).toBe(admin.userId);
    const mine = await db.select().from(notifications).where(eq(notifications.userId, alice.userId));
    expect(mine.map((n) => n.title)).toContain("Booking approved");
    await expectErr(decideBooking(db, admin, b.id, "decline", null, NOW), "CONFLICT");
  });

  it("declines with a reason and frees the slot", async () => {
    const b = await book(alice, MON, "18:00", "19:00");
    const declined = await decideBooking(db, admin, b.id, "decline", "Fest setup", NOW);
    expect(declined.status).toBe("declined");
    expect(declined.cancelReason).toBe("Fest setup");
    await expect(book(bob, MON, "18:00", "19:00")).resolves.toBeTruthy();
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "booking.decline"));
    expect(logs).toHaveLength(1);
  });

  it("admin-created bookings skip approval", async () => {
    const b = await book(admin, MON, "20:00", "21:00");
    expect(b.status).toBe("confirmed");
  });
});

describe("cancellation", () => {
  it("lets the requester cancel before the cutoff and records history", async () => {
    const b = await book(alice, MON, "18:00", "19:00", { participantIds: [bob.userId] });
    const c = await cancelBooking(db, alice, b.id, "Plans changed", NOW);
    expect(c.status).toBe("cancelled");
    expect(c.cancelledBy).toBe(alice.userId);
    expect(c.cancelReason).toBe("Plans changed");
    const events = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events.map((e) => e.action)).toEqual(["created", "cancelled"]);
    const bobNotes = await db.select().from(notifications).where(eq(notifications.userId, bob.userId));
    expect(bobNotes.map((n) => n.title)).toContain("Session cancelled");
    await expectErr(cancelBooking(db, alice, b.id, null, NOW), "CONFLICT");
    const list = await listMyBookings(db, alice.userId, { scope: "cancelled" }, NOW);
    expect(list.map((l) => l.id)).toEqual([b.id]);
  });

  it("blocks member cancellation inside the cutoff, but admins can still cancel", async () => {
    const b = await book(alice, MON, "18:00", "19:00");
    await expectErr(cancelBooking(db, alice, b.id, null, at(MON, "17:30")), "CONFLICT", /60 minutes/);
    await expectErr(cancelBooking(db, bob, b.id, null, NOW), "FORBIDDEN");
    const c = await cancelBooking(db, admin, b.id, "Room needed", at(MON, "18:10"));
    expect(c.status).toBe("cancelled");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "booking.cancel"));
    expect(logs).toHaveLength(1);
    const mine = await db.select().from(notifications).where(eq(notifications.userId, alice.userId));
    expect(mine.map((n) => n.title)).toContain("An admin cancelled your booking");
  });

  it("allows undoing a booking made moments ago even inside the cutoff", async () => {
    const realNow = new Date();
    const soon = new Date(Math.ceil((realNow.getTime() + 35 * 60_000) / 1_800_000) * 1_800_000);
    await setBooking({ maxDurationMinutes: 180 });
    // Use an always-open schedule so the test does not depend on the wall clock.
    const room = await defaultRoom();
    const { roomAvailability } = await import("@/db/schema");
    await db.delete(roomAvailability).where(eq(roomAvailability.roomId, room.id));
    await db.insert(roomAvailability).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ roomId: room.id, weekday, startMinute: 0, endMinute: 1440 })));
    const b = await createBooking(db, alice, { title: "Quick", type: "individual", startsAt: soon, endsAt: new Date(soon.getTime() + 3_600_000) }, realNow);
    const c = await cancelBooking(db, alice, b.id, null, new Date(realNow.getTime() + 60_000));
    expect(c.status).toBe("cancelled");
  });

  it("band leaders can cancel a band booking made by a bandmate", async () => {
    const band = await makeBand(alice.userId, [bob.userId]);
    const b = await book(bob, MON, "19:00", "20:00", { type: "band", bandId: band.id });
    const c = await cancelBooking(db, alice, b.id, null, NOW);
    expect(c.status).toBe("cancelled");
  });
});

describe("admin control", () => {
  it("books on behalf of a member, with override past limits", async () => {
    await setBooking({ dailyLimit: 1 });
    await book(alice, SAT, "09:00", "10:00");
    await expectErr(book(admin, SAT, "11:00", "12:00", { onBehalfOf: alice.userId }), "CONFLICT", /Daily limit/);
    const b = await book(admin, SAT, "11:00", "16:00", { onBehalfOf: alice.userId, override: true });
    expect(b.requestedBy).toBe(alice.userId);
    expect(b.createdBy).toBe(admin.userId);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "booking.create_on_behalf"));
    expect(logs).toHaveLength(1);
    // Override never bypasses overlap, opening hours or eligibility.
    await expectErr(book(admin, SAT, "11:30", "12:30", { onBehalfOf: bob.userId, override: true }), "CONFLICT");
    await expectErr(book(admin, TUE, "10:00", "11:00", { override: true }), "VALIDATION", /not open/);
    const pending = await member({ status: "pending" });
    await expectErr(book(admin, SAT, "18:00", "19:00", { onBehalfOf: pending.userId, override: true }), "FORBIDDEN");
    const bannedId = await createUser();
    await restrict(bannedId, "room_ban", admin.userId);
    await expectErr(book(admin, SAT, "18:00", "19:00", { onBehalfOf: bannedId, override: true }), "FORBIDDEN");
  });

  it("modifies a booking with re-validation and an audit trail", async () => {
    const a = await book(alice, MON, "18:00", "19:00");
    await book(bob, MON, "20:00", "21:00");
    await expectErr(modifyBooking(db, alice, a.id, { title: "Hack" }, NOW), "FORBIDDEN");
    await expectErr(modifyBooking(db, admin, a.id, { startsAt: at(MON, "20:30"), endsAt: at(MON, "21:30") }, NOW), "CONFLICT");
    await expectErr(modifyBooking(db, admin, a.id, { startsAt: at(TUE, "10:00"), endsAt: at(TUE, "11:00") }, NOW), "VALIDATION");
    const moved = await modifyBooking(db, admin, a.id, { startsAt: at(MON, "21:00"), endsAt: at(MON, "22:30"), title: "Moved jam" }, NOW);
    expect(moved.title).toBe("Moved jam");
    expect(moved.startsAt.toISOString()).toBe(at(MON, "21:00").toISOString());
    // Extending in place does not conflict with itself.
    await expect(modifyBooking(db, admin, a.id, { endsAt: at(MON, "23:00") }, NOW)).resolves.toBeTruthy();
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "booking.modify"));
    expect((log!.metadata as { before: { title: string } }).before.title).toBe("Evening jam");
    const mine = await db.select().from(notifications).where(eq(notifications.userId, alice.userId));
    expect(mine.map((n) => n.title)).toContain("Session rescheduled by an admin");
    const { rows, total } = await listBookingsAdmin(db, admin, { q: "moved" });
    expect(total).toBe(1);
    expect(rows[0]!.requesterName).toBe("Alice");
    await expectErr(listBookingsAdmin(db, alice, {}), "FORBIDDEN");
  });
});

describe("check-in and attendance", () => {
  it("checks in with the room code inside the window and records activity", async () => {
    const room = await defaultRoom();
    const b = await book(alice, MON, "18:00", "19:30", { participantIds: [bob.userId] });
    await expectErr(checkIn(db, alice, b.id, room.checkInCode, at(MON, "17:30")), "CONFLICT", /opens 15 minutes/);
    await expectErr(checkIn(db, alice, b.id, "wrong-code", at(MON, "18:05")), "VALIDATION", /not right/);
    const outsider = await member();
    await expectErr(checkIn(db, outsider, b.id, room.checkInCode, at(MON, "18:05")), "FORBIDDEN");
    expect(await db.select().from(memberActivities)).toHaveLength(0);

    const res = await checkIn(db, alice, b.id, room.checkInCode, at(MON, "17:50"));
    expect(res.alreadyCheckedIn).toBe(false);
    const again = await checkIn(db, alice, b.id, room.checkInCode, at(MON, "18:20"));
    expect(again.alreadyCheckedIn).toBe(true);
    const acts = await db.select().from(memberActivities);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ userId: alice.userId, type: "individual_session", occurredOn: MON, durationMinutes: 90, bookingId: b.id });
    await expectErr(checkIn(db, bob, b.id, room.checkInCode, at(MON, "19:30")), "CONFLICT", /over/);

    const detail = await getBookingDetail(db, alice, b.id, at(MON, "18:20"));
    expect(detail.viewer.hasCheckedIn).toBe(true);
    expect(detail.participants.find((p) => p.userId === alice.userId)!.attended).toBe(true);
    const bobView = await getBookingDetail(db, bob, b.id, at(MON, "18:20"));
    expect(bobView.viewer.canCheckIn).toBe(true);
  });

  it("locks out check-in after repeated wrong codes", async () => {
    const room = await defaultRoom();
    const b = await book(alice, MON, "18:00", "19:00");
    for (let i = 0; i < 5; i++) await expectErr(checkIn(db, alice, b.id, `guess-${i}`, at(MON, "18:05")), "VALIDATION");
    await expectErr(checkIn(db, alice, b.id, room.checkInCode, at(MON, "18:05")), "RATE_LIMITED");
  });

  it("QR scan finds the member's running session", async () => {
    const room = await defaultRoom();
    await expectErr(checkInByCode(db, alice, room.checkInCode, at(MON, "18:05")), "CONFLICT", /don't have a session/);
    const b = await book(alice, MON, "18:00", "19:00");
    await expectErr(checkInByCode(db, alice, "nope", at(MON, "18:05")), "VALIDATION");
    const res = await checkInByCode(db, alice, room.checkInCode, at(MON, "18:05"));
    expect(res.booking.id).toBe(b.id);
    expect(await db.select().from(bookingAttendance)).toHaveLength(1);
  });

  it("band rehearsals feed both member and band activity", async () => {
    const band = await makeBand(alice.userId, [bob.userId]);
    const b = await book(alice, MON, "19:00", "21:00", { type: "band", bandId: band.id });
    await expectErr(setAttendance(db, admin, b.id, alice.userId, true, NOW), "CONFLICT", /not started/);
    await expectErr(setAttendance(db, alice, b.id, alice.userId, true, at(MON, "19:10")), "FORBIDDEN");
    await setAttendance(db, admin, b.id, alice.userId, true, at(MON, "19:10"));
    await setAttendance(db, admin, b.id, bob.userId, true, at(MON, "19:15"));
    const outsider = await member();
    await expectErr(setAttendance(db, admin, b.id, outsider.userId, true, at(MON, "19:15")), "VALIDATION");
    let [ba] = await db.select().from(bandActivities).where(eq(bandActivities.bandId, band.id));
    expect(ba).toMatchObject({ attendees: 2, durationMinutes: 120, type: "band_rehearsal" });
    expect(await db.select().from(memberActivities)).toHaveLength(2);

    // Undo one mark.
    await setAttendance(db, admin, b.id, bob.userId, false, at(MON, "19:20"));
    [ba] = await db.select().from(bandActivities).where(eq(bandActivities.bandId, band.id));
    expect(ba!.attendees).toBe(1);
    expect(await db.select().from(memberActivities).where(eq(memberActivities.userId, bob.userId))).toHaveLength(0);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, b.id));
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["booking.attendance_mark", "booking.attendance_remove"]),
    );
  });

  it("cancelled bookings and plain reservations create no activity", async () => {
    const b1 = await book(alice, MON, "18:00", "19:00");
    await book(alice, TUE, "18:00", "19:00");
    await cancelBooking(db, alice, b1.id, null, NOW);
    expect(await db.select().from(memberActivities)).toHaveLength(0);
    // Even an admin cancellation after someone checked in wipes the derived activity.
    const room = await defaultRoom();
    const b3 = await book(bob, MON, "20:00", "21:00");
    await checkIn(db, bob, b3.id, room.checkInCode, at(MON, "20:05"));
    expect(await db.select().from(memberActivities)).toHaveLength(1);
    await cancelBooking(db, admin, b3.id, "Mistake", at(MON, "20:10"));
    expect(await db.select().from(memberActivities)).toHaveLength(0);
    expect(await db.select().from(bookingAttendance)).toHaveLength(0);
  });

  it("no-show removes activity; marking present on a no-show completes it", async () => {
    const room = await defaultRoom();
    const b = await book(alice, MON, "18:00", "19:00");
    await checkIn(db, alice, b.id, room.checkInCode, at(MON, "18:05"));
    const ns = await markNoShow(db, admin, b.id, at(MON, "19:30"));
    expect(ns.status).toBe("no_show");
    expect(await db.select().from(memberActivities)).toHaveLength(0);
    const back = await setAttendance(db, admin, b.id, alice.userId, true, at(MON, "19:40"));
    expect(back.status).toBe("completed");
    expect(await db.select().from(memberActivities)).toHaveLength(1);
    const b2 = await book(bob, TUE, "18:00", "19:00");
    await expectErr(markCompleted(db, admin, b2.id, NOW), "CONFLICT");
    expect((await markCompleted(db, admin, b2.id, at(TUE, "19:05"))).status).toBe("completed");
    expect(await db.select().from(memberActivities)).toHaveLength(1); // admin "completed" without attendance earns nothing
  });
});

describe("finalizePastBookings", () => {
  it("completes attended sessions, marks no-shows after the grace period, expires stale pending", async () => {
    const room = await defaultRoom();
    const attended = await book(alice, MON, "18:00", "19:00");
    const ghost = await book(bob, MON, "19:00", "20:00");
    const future = await book(bob, TUE, "19:00", "20:00");
    await setBooking({ requireApproval: true });
    const stale = await book(alice, MON, "21:00", "22:00");
    await checkIn(db, alice, attended.id, room.checkInCode, at(MON, "18:02"));

    // 20:30 — ghost ended 30 min ago: still inside the 60-minute grace.
    let res = await finalizePastBookings(db, at(MON, "20:30"));
    expect(res).toEqual({ completed: 1, noShow: 0, expired: 0 });
    res = await finalizePastBookings(db, at(MON, "21:05"));
    expect(res).toEqual({ completed: 0, noShow: 1, expired: 1 });
    res = await finalizePastBookings(db, at(MON, "21:10"));
    expect(res).toEqual({ completed: 0, noShow: 0, expired: 0 }); // idempotent

    const status = async (id: string) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status;
    expect(await status(attended.id)).toBe("completed");
    expect(await status(ghost.id)).toBe("no_show");
    expect(await status(stale.id)).toBe("declined");
    expect(await status(future.id)).toBe("confirmed");
    const auto = await db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, ghost.id));
    expect(auto.at(-1)).toMatchObject({ action: "auto_no_show", actorId: null, toStatus: "no_show" });
    expect(await db.select().from(memberActivities)).toHaveLength(1);

    const past = await listMyBookings(db, alice.userId, { scope: "past" }, at(MON, "23:00"));
    expect(past.map((p) => [p.id, p.attended])).toEqual([[attended.id, true]]);
  });
});

describe("queries", () => {
  it("schedule shows booker names subject to visibility", async () => {
    const band = await makeBand(alice.userId);
    await book(alice, MON, "18:00", "19:00", { type: "band", bandId: band.id, title: "Band set" });
    await db.update(userProfiles).set({ visibility: "admins" }).where(eq(userProfiles.userId, bob.userId));
    await book(bob, MON, "19:00", "20:00", { title: "Solo keys" });
    const range = { from: at(MON, "00:00"), to: at(TUE, "00:00") };

    const carol = await member({ name: "Carol" });
    let s = await getSchedule(db, carol, range);
    expect(s.bookings.map((b) => [b.title, b.bookedBy, b.bandName])).toEqual([
      ["Band set", "Alice", band.name],
      ["Solo keys", "Member", null],
    ]);
    const adminView = await getSchedule(db, admin, range);
    expect(adminView.bookings[1]!.bookedBy).toBe("Bob");
    const bobView = await getSchedule(db, bob, range);
    expect(bobView.bookings[1]).toMatchObject({ bookedBy: "Bob", isMine: true, isParticipant: true });

    await db.insert(clubSettings).values({ key: "visibility", value: { showBookerNames: false, directoryEnabled: true } });
    s = await getSchedule(db, carol, range);
    expect(s.bookings.map((b) => [b.title, b.bookedBy])).toEqual([
      ["Reserved", "Member"],
      ["Reserved", "Member"],
    ]);
    const pending = await member({ status: "pending" });
    await expectErr(getSchedule(db, pending, range), "FORBIDDEN");
    await expectErr(getBookingDetail(db, carol, "not-a-uuid"), "NOT_FOUND");
  });

  it("booking detail hides private fields from non-participants", async () => {
    const b = await book(alice, MON, "18:00", "19:00", { notes: "secret setlist" });
    const mine = await getBookingDetail(db, alice, b.id, NOW);
    expect(mine.notes).toBe("secret setlist");
    expect(mine.viewer).toMatchObject({ isOwner: true, canCancel: true, canCheckIn: false, canManage: false });
    expect(mine.events).toHaveLength(1);
    const other = await getBookingDetail(db, bob, b.id, NOW);
    expect(other.notes).toBeNull();
    expect(other.events).toEqual([]);
    expect(other.viewer.canCancel).toBe(false);
    const adminView = await getBookingDetail(db, admin, b.id, NOW);
    expect(adminView.viewer).toMatchObject({ canManage: true, canCancel: true });
  });

  it("suggests next available slots around existing bookings and reports room status", async () => {
    await db.delete(roomOpenOverrides); // test the plain weekly windows, not the academic calendar
    await book(alice, MON, "17:30", "18:30");
    const next = await getNextAvailable(db, { durationMinutes: 60, limit: 3 }, NOW);
    expect(next.map((n) => n.start.toISOString())).toEqual([
      at(MON, "18:30").toISOString(),
      at(MON, "19:30").toISOString(),
      at(MON, "20:30").toISOString(),
    ]);
    const closed = await getRoomStatusNow(db, NOW);
    expect(closed[0]!.state).toBe("closed");
    expect(closed[0]!.next?.title).toBe("Evening jam");
    const busy = await getRoomStatusNow(db, at(MON, "17:45"));
    expect(busy[0]).toMatchObject({ state: "in_session" });
    expect(busy[0]!.current?.bookedBy).toBe("Alice");
    const free = await getRoomStatusNow(db, at(MON, "19:07"));
    expect(free[0]!.state).toBe("free");
    expect(free[0]!.freeUntil?.toISOString()).toBe(at(TUE, "08:00").toISOString());
  });

  it("lists upcoming bookings for requester and participants", async () => {
    const b = await book(alice, MON, "18:00", "19:00", { participantIds: [bob.userId] });
    const forBob = await listMyBookings(db, bob.userId, { scope: "upcoming" }, NOW);
    expect(forBob).toHaveLength(1);
    expect(forBob[0]).toMatchObject({ id: b.id, isRequester: false, participantCount: 2 });
    expect(await listMyBookings(db, bob.userId, { scope: "past" }, NOW)).toHaveLength(0);
    // membership table is untouched by bookings
    expect(await db.select().from(clubMemberships).where(and(eq(clubMemberships.userId, bob.userId)))).toHaveLength(1);
  });
});
