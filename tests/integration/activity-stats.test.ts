import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { bandActivities, bandMembers, bands, bookingParticipants, bookings, memberActivities } from "@/db/schema";
import { addDays, fromLocal, parseHm } from "@/lib/time";
import type { Actor } from "@/server/actor";
import { recordBookingAttendance } from "@/server/services/activity";
import { getBandActivity, getMemberActivity, getMemberStats, getMiniActivity } from "@/server/services/activity-stats";
import { closeDb, db, defaultRoom, member, resetDb } from "../helpers";

// A fixed "now": Wednesday 2 Dec 2026, 21:00 IST.
const TODAY = "2026-12-02";
const NOW = fromLocal(TODAY, parseHm("21:00"));
const day = (offset: number) => addDays(TODAY, offset);

let alice: Actor;
let bob: Actor;

beforeEach(async () => {
  await resetDb();
  alice = await member({ name: "Alice" });
  bob = await member({ name: "Bob" });
});
afterAll(closeDb);

type Kind = "individual_session" | "band_rehearsal" | "event_participation" | "performance" | "contribution";
async function act(userId: string, date: string, type: Kind = "individual_session", minutes = 60, extra: Partial<typeof memberActivities.$inferInsert> = {}) {
  const [row] = await db
    .insert(memberActivities)
    .values({ userId, type, occurredOn: date, occurredAt: fromLocal(date, 18 * 60), durationMinutes: minutes, description: `${type} on ${date}`, ...extra })
    .returning();
  return row!;
}

let n = 0;
async function booking(requestedBy: string, date: string, status: "confirmed" | "cancelled" | "no_show" | "pending" | "completed", bandId?: string) {
  const room = await defaultRoom();
  const startsAt = fromLocal(date, 18 * 60 + (n++ % 6) * 60);
  const [b] = await db
    .insert(bookings)
    .values({
      roomId: room.id,
      title: bandId ? "Band rehearsal" : "Solo practice",
      type: bandId ? "band" : "individual",
      bandId: bandId ?? null,
      requestedBy,
      createdBy: requestedBy,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 90 * 60_000),
      status,
    })
    .returning();
  return b!;
}

describe("member contribution graph", () => {
  it("is empty — not broken — for a brand new member", async () => {
    const a = await getMemberActivity(db, alice.userId, { range: "1y" }, NOW);
    expect(a.totals).toMatchObject({ activities: 0, sessions: 0, practiceHours: 0, currentStreak: 0, longestStreak: 0, mostActiveMonth: null });
    expect(a.days).toEqual({});
    expect(a.recent).toEqual([]);
    expect(a.monthly).toHaveLength(12);
    expect(a.weeks.flat().filter((c) => c.inRange)).toHaveLength(365);
    expect(a.weeks.flat().every((c) => c.level === 0)).toBe(true);
    expect(a.to).toBe(TODAY);
  });

  it("reservations, cancellations and no-shows contribute nothing — only verified activity does", async () => {
    await booking(alice.userId, day(-1), "cancelled");
    await booking(alice.userId, day(-2), "no_show");
    await booking(alice.userId, day(-3), "completed"); // "completed" without attendance is still nothing
    await booking(alice.userId, day(2), "confirmed");
    await booking(alice.userId, day(3), "pending");
    let a = await getMemberActivity(db, alice.userId, { range: "3m" }, NOW);
    expect(a.totals.activities).toBe(0);
    expect(Object.keys(a.days)).toHaveLength(0);
    expect((await getMemberStats(db, alice.userId, NOW)).sessionsAttended).toBe(0);

    // the moment attendance is verified, exactly one cell lights up — and only once
    const attended = await booking(alice.userId, day(-4), "confirmed");
    await db.transaction(async (tx) => {
      await recordBookingAttendance(tx, attended, alice.userId, "admin", bob.userId);
      await recordBookingAttendance(tx, attended, alice.userId, "admin", bob.userId);
    });
    a = await getMemberActivity(db, alice.userId, { range: "3m" }, NOW);
    expect(a.totals).toMatchObject({ activities: 1, sessions: 1, practiceMinutes: 90, practiceHours: 1.5 });
    expect(a.days[day(-4)]).toMatchObject({ count: 1, minutes: 90 });
    expect(a.days[day(-4)]!.details[0]).toMatchObject({ type: "individual_session", description: "Solo practice", minutes: 90 });
  });

  it("builds cells, levels, tooltips, totals and streaks", async () => {
    // streak: today, yesterday, day before; a gap; then an older 4-day run
    for (const o of [0, -1, -2, -5, -6, -7, -8]) await act(alice.userId, day(o));
    await act(alice.userId, day(0), "band_rehearsal", 120);
    await act(alice.userId, day(0), "performance", 30);
    await act(bob.userId, day(0)); // someone else's activity is never mixed in

    const a = await getMemberActivity(db, alice.userId, { range: "3m" }, NOW);
    expect(a.totals).toMatchObject({
      activities: 9,
      sessions: 8, // the performance is activity but not a practice session
      practiceMinutes: 7 * 60 + 120,
      practiceHours: 9,
      activeDays: 7,
      currentStreak: 3,
      longestStreak: 4,
    });
    expect(a.byType).toMatchObject({ individual_session: 7, band_rehearsal: 1, performance: 1, contribution: 0 });

    const cells = a.weeks.flat();
    const cell = (d: string) => cells.find((c) => c.date === d)!;
    expect(cell(TODAY)).toMatchObject({ count: 3, level: 3, inRange: true });
    expect(cell(day(-1))).toMatchObject({ count: 1, level: 1 });
    expect(cell(day(-3))).toMatchObject({ count: 0, level: 0 });
    expect(a.days[TODAY]).toMatchObject({ count: 3, minutes: 210 });
    expect(a.days[TODAY]!.details.map((d) => d.type).sort()).toEqual(["band_rehearsal", "individual_session", "performance"]);
    expect(a.recent).toHaveLength(9);
    expect(a.recent[0]!.date).toBe(TODAY);
    expect(a.rangeTotals).toMatchObject({ activities: 9, sessions: 8, activeDays: 7 });
  });

  it("the streak survives until the end of the next day, then resets", async () => {
    await act(alice.userId, day(-1));
    await act(alice.userId, day(-2));
    expect((await getMemberActivity(db, alice.userId, {}, NOW)).totals.currentStreak).toBe(2);
    const tomorrow = new Date(NOW.getTime() + 86_400_000);
    const t = await getMemberActivity(db, alice.userId, {}, tomorrow);
    expect(t.totals).toMatchObject({ currentStreak: 0, longestStreak: 2 });
    expect(t.to).toBe(day(1));
  });

  it("uses the Asia/Kolkata calendar day, not UTC", async () => {
    // 00:30 IST on Dec 2 is still Dec 1 in UTC
    const justAfterMidnight = fromLocal(TODAY, 30);
    expect(justAfterMidnight.toISOString().slice(0, 10)).toBe("2026-12-01");
    const a = await getMemberActivity(db, alice.userId, {}, justAfterMidnight);
    expect(a.to).toBe(TODAY);
  });

  it("excludes revoked activity everywhere", async () => {
    await act(alice.userId, day(0));
    const bad = await act(alice.userId, day(-1), "contribution", 600);
    await db.update(memberActivities).set({ revokedAt: new Date() }).where(eq(memberActivities.id, bad.id));
    const a = await getMemberActivity(db, alice.userId, {}, NOW);
    expect(a.totals).toMatchObject({ activities: 1, currentStreak: 1 });
    expect(a.days[day(-1)]).toBeUndefined();
    expect((await getMiniActivity(db, [alice.userId], 12, NOW)).byUser[alice.userId]).toEqual({ [TODAY]: 1 });
  });

  it("range filters change the window, not the all-time totals", async () => {
    await act(alice.userId, day(-10));
    await act(alice.userId, day(-120));
    await act(alice.userId, day(-300));
    await act(alice.userId, day(-800));

    const r3 = await getMemberActivity(db, alice.userId, { range: "3m" }, NOW);
    const r6 = await getMemberActivity(db, alice.userId, { range: "6m" }, NOW);
    const r1 = await getMemberActivity(db, alice.userId, { range: "1y" }, NOW);
    const all = await getMemberActivity(db, alice.userId, { range: "all" }, NOW);
    expect([r3, r6, r1, all].map((r) => r.rangeTotals.activities)).toEqual([1, 2, 3, 4]);
    expect([r3, r6, r1, all].map((r) => r.totals.activities)).toEqual([4, 4, 4, 4]);
    expect(r3.from).toBe(day(-90));
    expect(all.from).toBe(day(-800));
    expect(all.weeks.length).toBeGreaterThan(110);
    expect(Object.keys(r3.days)).toEqual([day(-10)]);
  });

  it("reports monthly activity and the most active month", async () => {
    await act(alice.userId, "2026-12-01");
    await act(alice.userId, "2026-10-03", "individual_session", 90);
    await act(alice.userId, "2026-10-10", "band_rehearsal", 120);
    await act(alice.userId, "2026-10-17", "performance", 45);
    await act(alice.userId, "2025-11-30"); // older than the 12-month chart
    const a = await getMemberActivity(db, alice.userId, { range: "all" }, NOW);
    expect(a.totals.mostActiveMonth).toEqual({ month: "2026-10", label: "Oct 2026", count: 3 });
    expect(a.monthly.map((m) => m.month)).toEqual(expect.arrayContaining(["2026-01", "2026-12"]));
    expect(a.monthly[0]!.month).toBe("2026-01");
    expect(a.monthly.at(-1)).toMatchObject({ month: "2026-12", count: 1, minutes: 60, hours: 1 });
    expect(a.monthly.find((m) => m.month === "2026-10")).toMatchObject({ count: 3, minutes: 255, hours: 4.3 });
    expect(a.monthly.reduce((s, m) => s + m.count, 0)).toBe(4);
  });
});

describe("dashboard stats", () => {
  it("summarises practice, bands, streaks, upcoming reservations and events", async () => {
    await act(alice.userId, day(0), "individual_session", 60);
    await act(alice.userId, day(-1), "band_rehearsal", 120);
    await act(alice.userId, "2026-11-10", "individual_session", 30);
    await act(alice.userId, "2026-11-12", "performance", 45);
    await act(alice.userId, "2026-11-14", "event_participation", 0);

    const [approved] = await db.insert(bands).values({ name: "Live Band", slug: "live-band", description: "x", primaryGenre: "Rock", status: "approved", createdBy: alice.userId }).returning();
    const [pendingBand] = await db.insert(bands).values({ name: "Draft Band", slug: "draft-band", description: "x", primaryGenre: "Rock", status: "pending", createdBy: alice.userId }).returning();
    const [old] = await db.insert(bands).values({ name: "Old Band", slug: "old-band", description: "x", primaryGenre: "Rock", status: "approved", createdBy: bob.userId }).returning();
    await db.insert(bandMembers).values([
      { bandId: approved!.id, userId: alice.userId, role: "leader" },
      { bandId: pendingBand!.id, userId: alice.userId, role: "leader" },
      { bandId: old!.id, userId: bob.userId, role: "leader" },
      { bandId: old!.id, userId: alice.userId, role: "member", leftAt: new Date() },
    ]);

    await booking(alice.userId, day(1), "confirmed");
    await booking(alice.userId, day(2), "pending");
    await booking(alice.userId, day(3), "cancelled");
    await booking(alice.userId, day(-9), "completed");
    const bobs = await booking(bob.userId, day(4), "confirmed");
    await db.insert(bookingParticipants).values({ bookingId: bobs.id, userId: alice.userId });

    const s = await getMemberStats(db, alice.userId, NOW);
    expect(s).toEqual({
      practiceMinutes: 210,
      practiceHours: 3.5,
      sessionsAttended: 3,
      activeBands: 1,
      currentStreak: 2,
      longestStreak: 2,
      upcomingReservations: 3,
      eventParticipation: 2,
      thisMonth: { sessions: 2, minutes: 180, hours: 3, activeDays: 2 },
    });
    expect(await getMemberStats(db, bob.userId, NOW)).toMatchObject({ sessionsAttended: 0, activeBands: 1, upcomingReservations: 1 });
  });
});

describe("mini activity (directory cards)", () => {
  it("returns sparse per-user counts for the last N weeks in one call", async () => {
    await act(alice.userId, day(0));
    await act(alice.userId, day(0));
    await act(alice.userId, day(-83));
    await act(alice.userId, day(-84)); // just outside 12 weeks
    await act(bob.userId, day(-3));
    const mini = await getMiniActivity(db, [alice.userId, bob.userId, "ghost"], 12, NOW);
    expect(mini).toMatchObject({ from: day(-83), to: TODAY });
    expect(mini.byUser[alice.userId]).toEqual({ [TODAY]: 2, [day(-83)]: 1 });
    expect(mini.byUser[bob.userId]).toEqual({ [day(-3)]: 1 });
    expect(mini.byUser.ghost).toEqual({});
    expect((await getMiniActivity(db, [], 12, NOW)).byUser).toEqual({});
  });
});

describe("band contribution graph", () => {
  it("comes from attended rehearsals: one band row per session, however many members showed up", async () => {
    const [band] = await db.insert(bands).values({ name: "Static Bloom", slug: "static-bloom", description: "x", primaryGenre: "Rock", status: "approved", createdBy: alice.userId }).returning();
    await db.insert(bandMembers).values([
      { bandId: band!.id, userId: alice.userId, role: "leader" },
      { bandId: band!.id, userId: bob.userId, role: "member" },
    ]);
    const attended = await booking(alice.userId, day(-1), "confirmed", band!.id);
    await booking(alice.userId, day(-2), "cancelled", band!.id);
    await booking(alice.userId, day(-3), "no_show", band!.id);

    expect((await getBandActivity(db, band!.id, {}, NOW)).totals.activities).toBe(0);

    await db.transaction(async (tx) => {
      await recordBookingAttendance(tx, attended, alice.userId, "check_in", alice.userId);
      await recordBookingAttendance(tx, attended, bob.userId, "admin", alice.userId);
    });
    const a = await getBandActivity(db, band!.id, { range: "3m" }, NOW);
    expect(a.totals).toMatchObject({ activities: 1, sessions: 1, practiceMinutes: 90, currentStreak: 1 });
    expect(a.days[day(-1)]!.details[0]).toMatchObject({ type: "band_rehearsal", attendees: 2, minutes: 90 });
    expect(await db.select().from(bandActivities)).toHaveLength(1);

    // each member gets their own cell for the same rehearsal
    for (const u of [alice, bob]) {
      const m = await getMemberActivity(db, u.userId, { range: "3m" }, NOW);
      expect(m.days[day(-1)]!.details[0]).toMatchObject({ type: "band_rehearsal", bandName: "Static Bloom" });
    }

    const [row] = await db.select().from(bandActivities);
    await db.update(bandActivities).set({ revokedAt: new Date() }).where(eq(bandActivities.id, row!.id));
    expect((await getBandActivity(db, band!.id, {}, NOW)).totals.activities).toBe(0);
  });
});
