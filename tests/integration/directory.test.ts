import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  bandMembers,
  bands,
  bookings,
  clubMemberships,
  eventParticipants,
  eventRegistrations,
  events,
  memberActivities,
  moderationActions,
  userProfiles,
} from "@/db/schema";
import type { MusicalRole } from "@/lib/constants";
import { addDays, fromLocal, todayLocal } from "@/lib/time";
import type { Actor } from "@/server/actor";
import { findBandmates, getDirectoryFacets, getMemberProfile, searchMembers } from "@/server/services/directory";
import { updateSettingsSection } from "@/server/settings";
import { actorFor, closeDb, createUser, db, defaultRoom, member, resetDb } from "../helpers";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let viewer: Actor;
let admin: Actor;

beforeEach(async () => {
  await resetDb();
  viewer = await member({ name: "Viewer", primaryRole: "vocalist", genres: ["Rock", "Blues"] });
  admin = await member({ role: "admin", name: "Zed Admin" });
});
afterAll(closeDb);

async function person(
  name: string,
  opts: {
    primaryRole?: MusicalRole;
    secondaryRoles?: MusicalRole[];
    genres?: string[];
    instruments?: string[];
    looking?: boolean;
    entryYear?: number;
    year?: number;
    visibility?: "members" | "admins";
    showUpcoming?: boolean;
    rollNo?: string;
  } = {},
) {
  const id = await createUser({ name, primaryRole: opts.primaryRole, genres: opts.genres });
  await db
    .update(userProfiles)
    .set({
      secondaryRoles: opts.secondaryRoles ?? [],
      instruments: opts.instruments ?? [],
      lookingForBand: opts.looking ?? false,
      entryYear: opts.entryYear ?? null,
      academicYear: opts.year ?? 2,
      visibility: opts.visibility ?? "members",
      showUpcomingSessions: opts.showUpcoming ?? true,
      rollNo: opts.rollNo ?? null,
      collegeEmail: `${name.toLowerCase().replace(/\W/g, "")}@bitmesra.ac.in`,
    })
    .where(eq(userProfiles.userId, id));
  return id;
}

async function activity(userId: string, daysAgo: number, n = 1) {
  const date = addDays(todayLocal(), -daysAgo);
  for (let i = 0; i < n; i++) {
    await db.insert(memberActivities).values({
      userId,
      type: "contribution",
      occurredOn: date,
      occurredAt: fromLocal(date, 600 + i),
      durationMinutes: 60,
      description: "Verified session",
    });
  }
}

async function band(name: string, userIds: string[], status: "approved" | "pending" = "approved") {
  const [b] = await db
    .insert(bands)
    .values({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), description: "x", primaryGenre: "Rock", status, createdBy: userIds[0]! })
    .returning();
  await db.insert(bandMembers).values(userIds.map((userId, i) => ({ bandId: b!.id, userId, role: i === 0 ? ("leader" as const) : ("member" as const) })));
  return b!;
}

const names = (r: { items: Array<{ displayName: string }> }) => r.items.map((i) => i.displayName);

describe("directory search", () => {
  it("lists only active, visible members and never leaks contact details", async () => {
    await person("Anya", { rollNo: "BTECH/10001/24", entryYear: 2024 });
    await person("Hidden Hari", { visibility: "admins" });
    await createUser({ name: "Pending Pia", status: "pending" });
    await createUser({ name: "Rejected Raj", status: "rejected" });
    await createUser({ name: "Removed Ria", status: "removed" });
    await createUser({ name: "Bare Ben", bare: true });
    const suspended = await person("Suspended Sam");
    await db.insert(moderationActions).values({ userId: suspended, type: "suspension", reason: "conduct", createdBy: admin.userId });
    const banned = await person("Banned Bela"); // a room ban does not hide you from the directory
    await db.insert(moderationActions).values({ userId: banned, type: "room_ban", reason: "amps", createdBy: admin.userId });
    const expired = await person("Expired Eli"); // suspension already over
    await db.insert(moderationActions).values({
      userId: expired,
      type: "suspension",
      reason: "old",
      createdBy: admin.userId,
      startsAt: new Date(Date.now() - 10 * DAY),
      endsAt: new Date(Date.now() - DAY),
    });

    const res = await searchMembers(db, viewer, {});
    expect(names(res)).toEqual(["Anya", "Banned Bela", "Expired Eli", "Viewer", "Zed Admin"]);
    expect(res.total).toBe(5);

    const json = JSON.stringify(res);
    expect(json).not.toMatch(/@/);
    expect(json).not.toMatch(/email/i);
    expect(json).not.toMatch(/rollNo|BTECH\/10001/);
    expect(res.items.find((i) => i.displayName === "Anya")!.entryYear).toBe(2024);

    // admins with members.view also see admins-only profiles — but still nobody inactive
    const adminView = await searchMembers(db, admin, {});
    expect(names(adminView)).toContain("Hidden Hari");
    expect(names(adminView)).not.toContain("Suspended Sam");
    expect(names(adminView)).not.toContain("Pending Pia");
    expect(JSON.stringify(adminView)).not.toMatch(/@|rollNo/);
  });

  it("only active members may browse", async () => {
    const pending = await actorFor(await createUser({ status: "pending" }));
    const removed = await actorFor(await createUser({ status: "removed" }));
    await expect(searchMembers(db, pending, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(searchMembers(db, removed, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getMemberProfile(db, pending, viewer.userId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(findBandmates(db, pending, { roles: ["drummer"] })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await db.insert(moderationActions).values({ userId: viewer.userId, type: "suspension", reason: "x", createdBy: admin.userId });
    await expect(searchMembers(db, await actorFor(viewer.userId), {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("can be switched off for members (admins keep access)", async () => {
    await updateSettingsSection(db, admin.userId, "visibility", { showBookerNames: true, directoryEnabled: false });
    await expect(searchMembers(db, viewer, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getMemberProfile(db, viewer, admin.userId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await searchMembers(db, admin, {})).total).toBe(2);
    // your own profile is always reachable
    expect((await getMemberProfile(db, viewer, viewer.userId)).isSelf).toBe(true);
  });

  it("filters by role (primary or secondary), instrument, genre, years, band and name", async () => {
    const dan = await person("Dan", { primaryRole: "drummer", genres: ["Metal"], instruments: ["Drums", "Cajon"], entryYear: 2023, year: 3 });
    const kay = await person("Kay", { primaryRole: "keyboardist", secondaryRoles: ["drummer"], genres: ["Jazz", "Rock"], entryYear: 2024, looking: true });
    await person("Gia", { primaryRole: "guitarist", genres: ["Rock"], instruments: ["Electric Guitar"], entryYear: 2024 });
    const b = await band("Static Bloom", [dan, kay]);
    await band("Unapproved", [dan], "pending");

    expect(names(await searchMembers(db, viewer, { role: "drummer" }))).toEqual(["Dan", "Kay"]);
    expect(names(await searchMembers(db, viewer, { role: "vocalist" }))).toEqual(["Viewer"]);
    expect(names(await searchMembers(db, viewer, { instrument: "cajon" }))).toEqual(["Dan"]);
    expect(names(await searchMembers(db, viewer, { genre: "jazz" }))).toEqual(["Kay"]);
    expect(names(await searchMembers(db, viewer, { genre: "Rock", entryYear: 2024 }))).toEqual(["Gia", "Kay"]);
    expect(names(await searchMembers(db, viewer, { year: 3 }))).toEqual(["Dan"]);
    expect(names(await searchMembers(db, viewer, { bandId: b.id }))).toEqual(["Dan", "Kay"]);
    expect(names(await searchMembers(db, viewer, { lookingForBand: true }))).toEqual(["Kay"]);
    expect(names(await searchMembers(db, viewer, { q: "gi" }))).toEqual(["Gia"]);
    expect((await searchMembers(db, viewer, { q: "%" })).total).toBe(0);
    await expect(searchMembers(db, viewer, { role: "kazooist" })).rejects.toMatchObject({ code: "VALIDATION" });

    const page = await searchMembers(db, viewer, { limit: 2, offset: 1 });
    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(5);

    // cards show approved bands only
    const card = (await searchMembers(db, viewer, { q: "Dan" })).items[0]!;
    expect(card.bands.map((x) => x.name)).toEqual(["Static Bloom"]);
    expect(card.bands[0]).toMatchObject({ role: "leader", slug: "static-bloom" });

    const facets = await getDirectoryFacets(db, viewer);
    expect(facets.entryYears).toEqual([2024, 2023]);
    expect(facets.genres).toEqual(["Blues", "Jazz", "Metal", "Rock"]);
    expect(facets.instruments).toContain("Cajon");
  });

  it("attaches 12-week activity and the current streak from verified activity only", async () => {
    const dan = await person("Dan");
    await activity(dan, 0, 2);
    await activity(dan, 1);
    await activity(dan, 2);
    await activity(dan, 10);
    await activity(dan, 200); // outside the 12-week card window
    const res = await searchMembers(db, viewer, { q: "Dan" });
    const card = res.items[0]!;
    expect(card.currentStreak).toBe(3);
    expect(card.activityCount).toBe(5);
    expect(card.activity[todayLocal()]).toBe(2);
    expect(Object.keys(card.activity)).toHaveLength(4);
    expect(res.activityTo).toBe(todayLocal());
    expect(res.activityFrom).toBe(addDays(todayLocal(), -83));
  });
});

describe("member profile", () => {
  it("hides contact details from members, shows them to the owner and to admins", async () => {
    const dan = await person("Dan", { rollNo: "BTECH/10002/24", entryYear: 2024 });
    const seen = await getMemberProfile(db, viewer, dan);
    expect(seen).toMatchObject({ displayName: "Dan", isSelf: false, contact: null, entryYear: 2024 });
    expect(JSON.stringify(seen)).not.toMatch(/@|rollNo|BTECH\/10002/);

    const own = await getMemberProfile(db, await actorFor(dan), dan);
    expect(own.isSelf).toBe(true);
    expect(own.contact).toMatchObject({ collegeEmail: "dan@bitmesra.ac.in" });
    expect(own.contact!.email).toMatch(/@dhwani\.test$/);

    const asAdmin = await getMemberProfile(db, admin, dan);
    expect(asAdmin.contact).not.toBeNull();
    expect(JSON.stringify(asAdmin)).not.toMatch(/rollNo|BTECH\/10002/);
  });

  it("404s for hidden, pending, suspended, removed and unknown people — except for self and admins", async () => {
    const hidden = await person("Hidden", { visibility: "admins" });
    const pending = await createUser({ status: "pending" });
    const removed = await createUser({ status: "removed" });
    const suspended = await person("Susp");
    await db.insert(moderationActions).values({ userId: suspended, type: "suspension", reason: "x", createdBy: admin.userId });
    const bare = await createUser({ bare: true });

    for (const id of [hidden, pending, removed, suspended, bare, "does-not-exist"]) {
      await expect(getMemberProfile(db, viewer, id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    expect((await getMemberProfile(db, await actorFor(hidden), hidden)).visibility).toBe("admins");
    expect((await getMemberProfile(db, admin, hidden)).displayName).toBe("Hidden");
    expect((await getMemberProfile(db, admin, suspended)).displayName).toBe("Susp");
  });

  it("respects the upcoming-sessions privacy switch", async () => {
    const open = await person("Open");
    const shy = await person("Shy", { showUpcoming: false });
    const room = await defaultRoom();
    const mk = (userId: string, offset: number, status: "confirmed" | "cancelled" | "pending" = "confirmed") =>
      db.insert(bookings).values({
        roomId: room.id,
        title: `Session ${offset}`,
        type: "individual",
        requestedBy: userId,
        createdBy: userId,
        startsAt: new Date(Date.now() + offset * DAY),
        endsAt: new Date(Date.now() + offset * DAY + HOUR),
        status,
      });
    await mk(open, 1);
    await mk(open, 2, "cancelled");
    await mk(open, 3, "pending");
    await mk(shy, 4);

    const openProfile = await getMemberProfile(db, viewer, open);
    expect(openProfile.upcomingSessions!.map((s) => s.title)).toEqual(["Session 1"]);
    expect(openProfile.stats.upcomingReservations).toBe(2); // pending + confirmed, never cancelled

    expect((await getMemberProfile(db, viewer, shy)).upcomingSessions).toBeNull();
    expect((await getMemberProfile(db, await actorFor(shy), shy)).upcomingSessions).toHaveLength(1);
    expect((await getMemberProfile(db, admin, shy)).upcomingSessions).toHaveLength(1);
  });

  it("includes approved bands, stats and event participation", async () => {
    const dan = await person("Dan");
    await band("Static Bloom", [dan]);
    await band("Garage Draft", [dan], "pending");
    await activity(dan, 0);
    const mkEvent = async (title: string, status: "published" | "draft") =>
      (
        await db
          .insert(events)
          .values({
            title,
            slug: title.toLowerCase().replace(/\W+/g, "-"),
            type: "performance",
            description: "x",
            venue: "IC Arena",
            startsAt: new Date(Date.now() - 5 * DAY),
            endsAt: new Date(Date.now() - 5 * DAY + 2 * HOUR),
            status,
            createdBy: admin.userId,
          })
          .returning()
      )[0]!;
    const jam = await mkEvent("Live Jam", "published");
    const naad = await mkEvent("NAAD Night", "published");
    const draft = await mkEvent("Secret Gig", "draft");
    await db.insert(eventParticipants).values([
      { eventId: jam.id, userId: dan, role: "performer", attended: true, addedBy: admin.userId },
      { eventId: draft.id, userId: dan, role: "performer", addedBy: admin.userId },
    ]);
    await db.insert(eventRegistrations).values([
      { eventId: jam.id, userId: dan, status: "going" },
      { eventId: naad.id, userId: dan, status: "going" },
    ]);

    const p = await getMemberProfile(db, viewer, dan);
    expect(p.bands.map((b) => b.name)).toEqual(["Static Bloom"]);
    expect(p.stats).toMatchObject({ activeBands: 1, currentStreak: 1 });
    expect(p.events.map((e) => [e.title, e.role]).sort()).toEqual([
      ["Live Jam", "performer"],
      ["NAAD Night", "attendee"],
    ]);
    expect(p.joinedAt).toBeInstanceOf(Date);
  });
});

describe("find your bandmates", () => {
  it("ranks by role fit, shared genres, availability and verified activity — with reasons", async () => {
    const ace = await person("Ace", { primaryRole: "drummer", genres: ["Rock", "Blues"], looking: true });
    const bea = await person("Bea", { primaryRole: "drummer", genres: ["Jazz"] });
    const cal = await person("Cal", { primaryRole: "keyboardist", secondaryRoles: ["drummer", "bassist"], genres: ["Rock"] });
    const dee = await person("Dee", { primaryRole: "bassist", genres: ["Metal"] });
    await person("Gus", { primaryRole: "guitarist", genres: ["Rock"], looking: true }); // wrong role
    await person("Hid", { primaryRole: "drummer", genres: ["Rock"], visibility: "admins" }); // hidden
    await createUser({ name: "Pen", primaryRole: "drummer", status: "pending" });
    await activity(bea, 3, 2);
    await activity(dee, 60); // too old to count as "active this month"

    const res = await findBandmates(db, viewer, { roles: ["drummer", "bassist"] });
    expect(res.searchedGenres).toEqual(["Rock", "Blues"]); // defaults to the viewer's own genres
    expect(names(res)).toEqual(["Ace", "Bea", "Dee", "Cal"]);
    expect(res.total).toBe(4);

    const by = (n: string) => res.items.find((i) => i.displayName === n)!;
    expect(by("Ace")).toMatchObject({ score: 50 + 16 + 15, matchedRoles: ["drummer"], sharedGenres: ["Rock", "Blues"] });
    expect(by("Ace").reasons).toEqual(["Drummer (primary role)", "Into Rock, Blues", "Looking for a band"]);
    expect(by("Bea").score).toBe(50 + 10 + 2);
    expect(by("Bea").reasons).toEqual(["Drummer (primary role)", "Active this month"]);
    expect(by("Dee")).toMatchObject({ score: 50, reasons: ["Bassist (primary role)"] });
    expect(by("Cal").score).toBe(25 + 8);
    expect(by("Cal").matchedRoles).toEqual(["drummer", "bassist"]);
    expect(by("Cal").reasons[0]).toBe("Also plays as drummer, bassist");

    expect(names(res)).not.toContain("Viewer");
    expect(JSON.stringify(res)).not.toMatch(/@|rollNo/);
    void ace;
    void cal;
  });

  it("honours explicit genres, excludes the searcher, and hides admins-only profiles even from admins", async () => {
    await person("Jazzy", { primaryRole: "vocalist", genres: ["Jazz"] });
    await person("Rocky", { primaryRole: "vocalist", genres: ["Rock"] });
    await person("Hid", { primaryRole: "vocalist", genres: ["Jazz"], visibility: "admins" });
    const res = await findBandmates(db, viewer, { roles: ["vocalist"], genres: ["jazz"] });
    expect(names(res)).toEqual(["Jazzy", "Rocky"]);
    expect(res.items[0]!.sharedGenres).toEqual(["Jazz"]);
    expect(names(await findBandmates(db, admin, { roles: ["vocalist"], genres: ["Jazz"] }))).toEqual(["Jazzy", "Rocky", "Viewer"]);
    expect((await findBandmates(db, viewer, { roles: ["vocalist"], limit: 1 })).items).toHaveLength(1);
  });

  it("validates input", async () => {
    await expect(findBandmates(db, viewer, { roles: [] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(findBandmates(db, viewer, { roles: ["soulmate"] })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(findBandmates(db, viewer, {})).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("role changes take effect immediately", async () => {
    const id = await person("Late", { primaryRole: "drummer" });
    expect(names(await findBandmates(db, viewer, { roles: ["drummer"] }))).toEqual(["Late"]);
    await db.update(clubMemberships).set({ status: "removed" }).where(eq(clubMemberships.userId, id));
    expect((await findBandmates(db, viewer, { roles: ["drummer"] })).total).toBe(0);
  });
});
