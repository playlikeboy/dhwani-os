import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  bandMembers,
  bands,
  bookings,
  clubMemberships,
  equipment,
  eventParticipants,
  events,
  userProfiles,
} from "@/db/schema";
import { resolvePeriod } from "@/lib/periods";
import { DEFAULT_SETTINGS } from "@/lib/settings-schema";
import { fromLocal, parseHm } from "@/lib/time";
import type { Actor } from "@/server/actor";
import { AppError } from "@/server/errors";
import { recordBookingAttendance, recordEventActivity } from "@/server/services/activity";
import {
  SCORE_WEIGHTS,
  exportActivityCsv,
  exportBookingsCsv,
  exportMembersCsv,
  getAdminDashboard,
  getBandLeaderboard,
  getBookingPatterns,
  getClubOverview,
  getMemberHighlights,
  getMemberLeaderboard,
  getMonthlyTrends,
  getMyAnalytics,
  getSemesterReport,
  getTopBookingBand,
  longestRun,
  periodFor,
} from "@/server/services/analytics";
import { closeDb, db, defaultRoom, member, resetDb } from "../helpers";

/** Wed 18 Nov 2026, 17:30 IST */
const NOW = new Date("2026-11-18T12:00:00Z");
/** Mon 2 Nov → Sun 15 Nov 2026: exactly two IST weeks. */
const PERIOD = resolvePeriod({ kind: "custom", from: "2026-11-02", to: "2026-11-15" }, DEFAULT_SETTINGS.club, NOW);
const at = (d: string, hm: string) => fromLocal(d, parseHm(hm));

let admin: Actor, A: Actor, B: Actor, C: Actor, H: Actor, S: Actor;
let alphaId: string, spamId: string, roomId: string, eventId: string;

type Status = "confirmed" | "completed" | "cancelled" | "no_show" | "pending";

async function book(o: {
  by: Actor;
  date: string;
  from: string;
  to: string;
  status: Status;
  bandId?: string;
  attendees?: Actor[];
  title?: string;
}) {
  const [row] = await db
    .insert(bookings)
    .values({
      roomId,
      title: o.title ?? "Practice",
      type: o.bandId ? "band" : "individual",
      bandId: o.bandId ?? null,
      requestedBy: o.by.userId,
      createdBy: o.by.userId,
      startsAt: at(o.date, o.from),
      endsAt: at(o.date, o.to),
      status: o.status,
    })
    .returning();
  for (const who of o.attendees ?? []) await recordBookingAttendance(db, row!, who.userId, "admin", admin.userId);
  return row!;
}

async function band(name: string, leader: Actor, others: Actor[] = []) {
  return db.transaction(async (tx) => {
    const [b] = await tx
      .insert(bands)
      .values({
        name,
        slug: name.toLowerCase().replace(/\s+/g, "-"),
        description: `${name} band`,
        primaryGenre: "Rock",
        status: "approved",
        createdBy: leader.userId,
      })
      .returning();
    await tx.insert(bandMembers).values([
      { bandId: b!.id, userId: leader.userId, role: "leader" as const },
      ...others.map((o) => ({ bandId: b!.id, userId: o.userId, role: "member" as const })),
    ]);
    return b!.id;
  });
}

beforeAll(async () => {
  await resetDb();
  roomId = (await defaultRoom()).id;
  admin = await member({ name: "Admin", role: "admin", primaryRole: "keyboardist" });
  A = await member({ name: "Aarohi", primaryRole: "guitarist" });
  B = await member({ name: "Bhuvan", primaryRole: "drummer" });
  C = await member({ name: "Charu", primaryRole: "vocalist" });
  H = await member({ name: "Hidden Hari", primaryRole: "bassist" });
  S = await member({ name: "Spammer", primaryRole: "guitarist" });
  await member({ name: "Applicant", status: "pending" });
  await db.update(userProfiles).set({ visibility: "admins" }).where(eq(userProfiles.userId, H.userId));
  await db
    .update(clubMemberships)
    .set({ joinedAt: at("2026-10-10", "12:00") })
    .where(inArray(clubMemberships.userId, [admin, A, B, C, H, S].map((x) => x.userId)));

  alphaId = await band("Alpha", A, [B]);
  spamId = await band("Spam Unit", S);

  // Alpha: three attended rehearsals (6 room-hours) across both weeks, plus one cancelled.
  await book({ by: A, bandId: alphaId, date: "2026-11-03", from: "18:00", to: "20:00", status: "completed", attendees: [A, B] });
  await book({ by: A, bandId: alphaId, date: "2026-11-05", from: "18:00", to: "20:00", status: "completed", attendees: [A, B] });
  await book({ by: A, bandId: alphaId, date: "2026-11-10", from: "18:00", to: "20:00", status: "completed", attendees: [A] });
  await book({ by: A, bandId: alphaId, date: "2026-11-12", from: "18:00", to: "20:00", status: "cancelled" });
  // Spam Unit: ten reservations, nobody ever verified present.
  for (let d = 2; d <= 11; d++) {
    await book({
      by: S,
      bandId: spamId,
      date: `2026-11-${String(d).padStart(2, "0")}`,
      from: "21:00",
      to: "22:00",
      status: d <= 9 ? "no_show" : "completed",
    });
  }
  // Individuals.
  await book({ by: C, date: "2026-11-07", from: "10:00", to: "11:30", status: "completed", attendees: [C] });
  await book({ by: H, date: "2026-11-08", from: "10:00", to: "11:00", status: "completed", attendees: [H] });
  await book({ by: C, date: "2026-11-09", from: "20:30", to: "21:30", status: "cancelled" });
  await book({ by: C, date: "2026-11-14", from: "10:00", to: "11:00", status: "completed" }); // booked, never verified
  await book({ by: A, date: "2026-11-13", from: "19:00", to: "20:00", status: "no_show" });
  // Outside the period.
  await book({ by: A, date: "2026-10-20", from: "18:00", to: "19:00", status: "completed", attendees: [A] });

  const [ev] = await db
    .insert(events)
    .values({
      title: "Live Jam",
      slug: "live-jam",
      type: "jam",
      description: "Jam night",
      venue: "IC Arena",
      startsAt: at("2026-11-14", "18:00"),
      endsAt: at("2026-11-14", "20:00"),
      status: "published",
      createdBy: admin.userId,
    })
    .returning();
  eventId = ev!.id;
  await recordEventActivity(db, {
    userId: A.userId,
    eventId,
    type: "event_participation",
    occurredAt: ev!.startsAt,
    durationMinutes: 120,
    description: "Live Jam",
    verifiedBy: admin.userId,
  });
  await db.insert(eventParticipants).values({ eventId, bandId: alphaId, role: "performer", attended: true, addedBy: admin.userId });
  await db.insert(equipment).values({ name: "Snare", category: "drums", condition: "needs_repair" });
});

afterAll(closeDb);

describe("club overview", () => {
  it("separates bookings from attended sessions", async () => {
    const o = await getClubOverview(db, C, PERIOD, NOW);
    expect(o.activeMembers).toBe(6);
    expect(o.approvedBands).toBe(2);
    expect(o.totalBookings).toBe(19);
    expect(o.completedSessions).toBe(5); // cancelled + unverified "completed" bookings are not sessions
    expect(o.cancelledBookings).toBe(2);
    expect(o.noShows).toBe(9);
    expect(o.practiceHours).toBe(8.5);
    expect(o.memberHours).toBe(14.5); // A 6+2 (event), B 4, C 1.5, H 1
    expect(o.eventParticipation).toBe(1);
    expect(o.eventsHeld).toBe(1);
    expect(o.upcomingBookings).toBe(0);
  });

  it("computes rates from real rows", async () => {
    const o = await getClubOverview(db, C, PERIOD, NOW);
    expect(o.cancellationRate).toBeCloseTo(2 / 19, 10);
    expect(o.noShowRate).toBeCloseTo(9 / 14, 10);
  });

  it("utilization = booked ÷ bookable minutes from the weekly schedule", async () => {
    const o = await getClubOverview(db, C, PERIOD, NOW);
    // 10 weekdays × (480 + 390) + 4 weekend days × 1440 = 14 460 bookable minutes; 510 booked.
    expect(o.availableHours).toBe(241);
    expect(o.bookedHours).toBe(8.5);
    expect(o.roomUtilization).toBeCloseTo(510 / 14460, 10);
    const all = await getClubOverview(db, C, await periodFor(db, { kind: "all" }, NOW), NOW);
    expect(all.roomUtilization).toBeGreaterThan(0);
    expect(all.roomUtilization).toBeLessThanOrEqual(1);
    expect(all.completedSessions).toBe(6);
  });

  it("requires an active member", async () => {
    const pending = await member({ status: "pending" });
    await expect(getClubOverview(db, pending, PERIOD, NOW)).rejects.toBeInstanceOf(AppError);
  });
});

describe("booking patterns", () => {
  it("buckets by IST weekday and hour, keeping attended separate", async () => {
    const p = await getBookingPatterns(db, C, PERIOD);
    expect(p.byWeekday.reduce((n, d) => n + d.bookings, 0)).toBe(17); // cancelled excluded
    expect(p.byWeekday.reduce((n, d) => n + d.attended, 0)).toBe(5);
    expect(p.byWeekday[2]).toMatchObject({ label: "Tuesday", attended: 2 });
    expect(p.byHour[18]).toMatchObject({ bookings: 3, attended: 3 });
    expect(p.byHour[21]).toMatchObject({ bookings: 10, attended: 0 });
    expect(p.heatmap[2]![18]).toBe(2);
    expect(p.attendedHeatmap[6]![10]).toBe(1);
    expect(p.busiestHour).toBe(21);
  });
});

describe("monthly trends", () => {
  it("aggregates per IST month", async () => {
    const t = await getMonthlyTrends(db, C, 2, NOW);
    expect(t.map((m) => m.month)).toEqual(["2026-10", "2026-11"]);
    expect(t[0]).toMatchObject({ bookings: 1, completedSessions: 1, practiceHours: 1, activeMembers: 1, newMembers: 6 });
    expect(t[1]).toMatchObject({ bookings: 19, completedSessions: 5, practiceHours: 8.5, activeMembers: 4, newMembers: 0 });
  });
});

describe("band leaderboard", () => {
  it("ranks verified practice above booking volume", async () => {
    const lb = await getBandLeaderboard(db, C, PERIOD, 10, NOW);
    expect(lb.map((b) => b.name)).toEqual(["Alpha", "Spam Unit"]);
    const [alpha, spam] = lb as [(typeof lb)[number], (typeof lb)[number]];
    expect(alpha).toMatchObject({
      rank: 1,
      bookingCount: 4,
      attendedSessions: 3,
      attendedHours: 6,
      activeWeeks: 2,
      consistency: 1,
      eventParticipation: 1,
      noShows: 0,
      memberCount: 2,
    });
    expect(alpha.score).toBe(3 * 10 + 6 * 4 + 40 + 15);
    expect(spam).toMatchObject({ rank: 2, bookingCount: 10, attendedSessions: 0, attendedHours: 0, noShows: 8 });
    expect(spam.bookingCount).toBeGreaterThan(alpha.bookingCount);
    expect(spam.score).toBe(-8 * SCORE_WEIGHTS.noShowPenalty);
  });

  it("reports the top booker as a separate, clearly-labelled statistic", async () => {
    expect(await getTopBookingBand(db, C, PERIOD)).toMatchObject({ name: "Spam Unit", bookingCount: 10, attendedSessions: 0 });
  });
});

describe("member leaderboard", () => {
  it("counts only verified activity and penalises no-shows", async () => {
    const lb = await getMemberLeaderboard(db, admin, PERIOD, 10);
    expect(lb.map((m) => m.displayName)).toEqual(["Aarohi", "Bhuvan", "Charu", "Hidden Hari"]);
    expect(lb[0]).toMatchObject({
      rank: 1,
      sessions: 3,
      practiceHours: 6,
      events: 1,
      activeDays: 4,
      longestStreak: 1,
      collaborators: 1,
      bands: 1,
      noShows: 1,
      score: 30 + 24 + 15 + 8 + 3 + 2 - 12,
    });
    expect(lb[1]).toMatchObject({ sessions: 2, practiceHours: 4, score: 20 + 16 + 4 + 3 + 2 });
    // Charu has 3 bookings in the period but only one verified session.
    expect(lb[2]).toMatchObject({ sessions: 1, practiceHours: 1.5, score: 10 + 6 + 2 + 3 });
    // The spammer made 10 reservations and never showed: not on the board at all.
    expect(lb.find((m) => m.userId === S.userId)).toBeUndefined();
  });

  it("hides admins-only profiles from member viewers but not from themselves or admins", async () => {
    const forMember = await getMemberLeaderboard(db, C, PERIOD, 10);
    expect(forMember.map((m) => m.displayName)).toEqual(["Aarohi", "Bhuvan", "Charu"]);
    const forHidden = await getMemberLeaderboard(db, H, PERIOD, 10);
    expect(forHidden.some((m) => m.userId === H.userId)).toBe(true);
  });

  it("respects the limit", async () => {
    expect(await getMemberLeaderboard(db, admin, PERIOD, 2)).toHaveLength(2);
  });

  it("derives highlights", async () => {
    const h = await getMemberHighlights(db, admin, PERIOD);
    expect(h.mostActive?.displayName).toBe("Aarohi");
    expect(h.mostHours?.displayName).toBe("Aarohi");
    expect(h.highestAttendance?.displayName).toBe("Aarohi");
    expect(h.mostConsistent?.displayName).toBe("Aarohi");
    expect(h.mostCollaborative?.displayName).toBe("Aarohi");
    expect(Object.fromEntries(h.byRole.map((r) => [r.role, r.member.displayName]))).toEqual({
      guitarist: "Aarohi",
      drummer: "Bhuvan",
      vocalist: "Charu",
      bassist: "Hidden Hari",
    });
  });

  it("longestRun counts consecutive days", () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun(["2026-11-03", "2026-11-05"])).toBe(1);
    expect(longestRun(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-03", "2026-11-04"])).toBe(3);
  });
});

describe("my analytics", () => {
  it("returns the viewer's own numbers and rank", async () => {
    const mine = await getMyAnalytics(db, C, PERIOD);
    expect(mine).toMatchObject({ sessions: 1, practiceHours: 1.5, events: 0, rank: 3, rankedMembers: 4, noShows: 0 });
    expect(mine.byWeekday[6]).toMatchObject({ label: "Saturday", sessions: 1, hours: 1.5 });
    expect(mine.bandSplit).toEqual([{ bandId: null, name: "Solo practice", sessions: 1, hours: 1.5 }]);
    const a = await getMyAnalytics(db, A, PERIOD);
    expect(a.bandSplit).toEqual([{ bandId: alphaId, name: "Alpha", sessions: 3, hours: 6 }]);
    expect(a.rank).toBe(1);
    const s = await getMyAnalytics(db, S, PERIOD);
    expect(s).toMatchObject({ sessions: 0, rank: null });
  });
});

describe("admin-only surfaces", () => {
  it("rejects non-admins", async () => {
    for (const call of [
      () => getAdminDashboard(db, C, NOW),
      () => exportBookingsCsv(db, C, PERIOD),
      () => exportMembersCsv(db, C, PERIOD),
      () => exportActivityCsv(db, C, PERIOD),
      () => getSemesterReport(db, C, NOW),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("builds the admin dashboard from live data", async () => {
    const d = await getAdminDashboard(db, admin, NOW);
    expect(d.pendingMembers.count).toBe(2);
    expect(d.pendingMembers.items[0]?.displayName).toBe("Applicant");
    expect(d.pendingBands.count).toBe(0);
    expect(d.pendingBookings.count).toBe(0);
    expect(d.upcomingReservations).toEqual([]);
    expect(d.room).toMatchObject({ state: "free", current: null, freeUntil: null });
    expect(d.issues.equipmentNeedingRepair.map((e) => e.name)).toEqual(["Snare"]);
    expect(d.issues.unresolvedBookings).toEqual([]);
    expect(d.mostActiveBands[0]?.name).toBe("Alpha");
    expect(d.mostActiveMembers[0]?.displayName).toBe("Aarohi");
  });

  it("shows live room state", async () => {
    await db.transaction(async (tx) => {
      await tx.insert(bookings).values({
        roomId,
        title: "Right now",
        type: "individual",
        requestedBy: B.userId,
        createdBy: B.userId,
        startsAt: new Date(NOW.getTime() - 30 * 60_000),
        endsAt: new Date(NOW.getTime() + 30 * 60_000),
        status: "confirmed",
      });
      const d = await getAdminDashboard(tx, admin, NOW);
      expect(d.room).toMatchObject({ state: "in_use", current: { title: "Right now", who: "Bhuvan" } });
      expect(d.upcomingReservations).toHaveLength(1);
      const later = await getAdminDashboard(tx, admin, new Date(NOW.getTime() + 2 * 3_600_000));
      expect(later.issues.unresolvedBookings.map((b) => b.title)).toEqual(["Right now"]);
      tx.rollback();
    }).catch((e: unknown) => {
      if (!(e instanceof Error) || !/rollback/i.test(e.message)) throw e;
    });
  });

  it("exports CSV", async () => {
    const bookingsCsv = await exportBookingsCsv(db, admin, PERIOD);
    const lines = bookingsCsv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(20);
    expect(lines[0]).toContain("Starts (IST)");
    expect(bookingsCsv).toContain("2026-11-03 18:00");
    const membersCsv = await exportMembersCsv(db, admin, PERIOD);
    expect(membersCsv.split("\r\n")[0]).toContain("Roll no,Entry year");
    expect(membersCsv).toMatch(/Aarohi,.*,Alpha,3,6,1,5,1\r\n/);
    const activityCsv = await exportActivityCsv(db, admin, PERIOD);
    expect(activityCsv.trimEnd().split("\r\n")).toHaveLength(1 + 8); // 7 attendance marks + 1 event
  });

  it("builds the semester report", async () => {
    const r = await getSemesterReport(db, admin, NOW);
    expect(r.period.label).toBe("Odd Semester 2026");
    expect(r.overview.completedSessions).toBe(6);
    expect(r.events).toEqual([expect.objectContaining({ title: "Live Jam", attended: 1 })]);
    expect(r.topBands[0]?.name).toBe("Alpha");
    expect(r.trends.at(-1)?.month).toBe("2026-11");
    expect(r.membership).toMatchObject({ joined: 6, pending: 2 });
  });
});
