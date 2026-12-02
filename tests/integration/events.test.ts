import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  bandActivities,
  bandMembers,
  bands,
  eventRegistrations,
  events,
  memberActivities,
  notifications,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import {
  addParticipant,
  cancelEvent,
  completeEvent,
  createEvent,
  getCalendarEvents,
  getEvent,
  listEventRegistrations,
  listEvents,
  listEventsAdmin,
  listMyEvents,
  markRegistrantAttended,
  publishEvent,
  removeParticipant,
  rsvp,
  setParticipantAttended,
  setRegistrationOpen,
  unpublishEvent,
  updateEvent,
} from "@/server/services/events";
import { updateSettingsSection } from "@/server/settings";
import { DEFAULT_SETTINGS } from "@/lib/settings-schema";
import { closeDb, db, member, resetDb } from "../helpers";

const HOUR = 3_600_000;
const future = (h: number) => new Date(Date.now() + h * HOUR);

const base = (over: Record<string, unknown> = {}) => ({
  title: "Live Jam",
  type: "jam",
  description: "One-day showdown at IC Arena.",
  venue: "IC Arena",
  startsAt: future(48),
  endsAt: future(51),
  registrationOpen: true,
  ...over,
});

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

/** Insert an event that has already started (services refuse attendance before the start). */
async function startedEvent(adminId: string, over: Partial<typeof events.$inferInsert> = {}) {
  const [row] = await db
    .insert(events)
    .values({
      title: "NAAD Night",
      slug: `naad-${Math.random().toString(36).slice(2, 8)}`,
      type: "festival",
      description: "Flagship fest",
      venue: "Main Stage",
      startsAt: future(-3),
      endsAt: future(-1),
      status: "published",
      publishedAt: future(-100),
      createdBy: adminId,
      ...over,
    })
    .returning();
  return row!;
}

async function makeBand(leaderId: string, memberIds: string[] = [], name = "Antimony") {
  const [band] = await db
    .insert(bands)
    .values({
      name,
      slug: name.toLowerCase().replace(/\W+/g, "-"),
      description: "Test band",
      primaryGenre: "Rock",
      status: "approved",
      createdBy: leaderId,
    })
    .returning();
  await db.insert(bandMembers).values({ bandId: band!.id, userId: leaderId, role: "leader" });
  for (const userId of memberIds) await db.insert(bandMembers).values({ bandId: band!.id, userId, role: "member" });
  return band!;
}

beforeEach(resetDb);
afterAll(closeDb);

describe("event lifecycle & visibility", () => {
  it("only event managers can create events", async () => {
    const plain = await member();
    const moderator = await member({ role: "moderator" });
    await expectCode(createEvent(db, plain, base()), "FORBIDDEN");
    await expectCode(createEvent(db, moderator, base()), "FORBIDDEN");
    expect(await db.select().from(events)).toHaveLength(0);
  });

  it("validates input and generates unique slugs", async () => {
    const admin = await member({ role: "admin" });
    await expectCode(createEvent(db, admin, base({ endsAt: future(1), startsAt: future(2) })), "VALIDATION");
    await expectCode(createEvent(db, admin, base({ title: "x" })), "VALIDATION");
    const a = await createEvent(db, admin, base());
    const b = await createEvent(db, admin, base());
    expect(a.slug).toBe("live-jam");
    expect(b.slug).toBe("live-jam-2");
  });

  it("keeps drafts invisible to members until published", async () => {
    const admin = await member({ role: "admin" });
    const viewer = await member();
    const { id, slug } = await createEvent(db, admin, base());

    expect(await listEvents(db, viewer, { scope: "all" })).toHaveLength(0);
    await expectCode(getEvent(db, viewer, id), "NOT_FOUND");
    await expectCode(getEvent(db, viewer, slug), "NOT_FOUND");
    await expectCode(rsvp(db, viewer, { eventId: id, status: "going" }), "NOT_FOUND");
    expect(await listEvents(db, admin, { scope: "all" })).toHaveLength(1);
    expect(await getCalendarEvents(db, { from: future(0), to: future(100) })).toHaveLength(0);

    await publishEvent(db, admin, id);
    expect((await listEvents(db, viewer))[0]?.id).toBe(id);
    expect((await getEvent(db, viewer, slug)).title).toBe("Live Jam");
    expect(await getCalendarEvents(db, { from: future(0), to: future(100) })).toHaveLength(1);
    expect(await listEvents(db, viewer, { scope: "past" })).toHaveLength(0);
    expect(await listEvents(db, viewer, { type: "workshop" })).toHaveLength(0);
  });

  it("notifies every active member exactly once, even when re-published", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const b = await member();
    const pending = await member({ status: "pending" });
    const { id } = await createEvent(db, admin, base());

    await publishEvent(db, admin, id);
    await publishEvent(db, admin, id); // idempotent
    await unpublishEvent(db, admin, id);
    await publishEvent(db, admin, id);

    const rows = await db.select().from(notifications).where(eq(notifications.category, "event"));
    expect(rows.map((r) => r.userId).sort()).toEqual([a.userId, b.userId].sort());
    expect(rows.every((r) => r.dedupeKey === `event-published:${id}`)).toBe(true);
    expect(rows.some((r) => r.userId === pending.userId || r.userId === admin.userId)).toBe(false);
  });

  it("respects the events notification preference", async () => {
    const admin = await member({ role: "admin" });
    const muted = await member();
    const { updatePreferences } = await import("@/server/services/notifications");
    await updatePreferences(db, muted.userId, { events: false });
    const { id } = await createEvent(db, admin, base());
    await publishEvent(db, admin, id);
    expect(await db.select().from(notifications).where(eq(notifications.userId, muted.userId))).toHaveLength(0);
  });

  it("cancelling tells registrants and blocks further RSVPs", async () => {
    const admin = await member({ role: "admin" });
    const going = await member();
    const bystander = await member();
    const { id } = await createEvent(db, admin, base());
    await publishEvent(db, admin, id);
    await rsvp(db, going, { eventId: id, status: "going" });
    await cancelEvent(db, admin, id, "Venue flooded");

    const cancelled = await db.select().from(notifications).where(eq(notifications.dedupeKey, `event-cancelled:${id}`));
    expect(cancelled.map((n) => n.userId)).toEqual([going.userId]);
    expect(cancelled[0]?.body).toBe("Venue flooded");
    await expectCode(rsvp(db, bystander, { eventId: id, status: "going" }), "CONFLICT");
    await expectCode(publishEvent(db, admin, id), "CONFLICT");
    // cancelled events drop out of the member's upcoming list but stay reachable
    expect(await listEvents(db, bystander)).toHaveLength(0);
    expect((await getEvent(db, bystander, id)).status).toBe("cancelled");
  });

  it("updates events and refuses capacity below current attendance", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    const { id } = await createEvent(db, admin, base({ capacity: 5 }));
    await publishEvent(db, admin, id);
    await rsvp(db, plain, { eventId: id, status: "going" });
    await rsvp(db, admin, { eventId: id, status: "going" });
    await expectCode(updateEvent(db, admin, { eventId: id, capacity: 1 }), "CONFLICT");
    await expectCode(updateEvent(db, plain, { eventId: id, title: "Hacked" }), "FORBIDDEN");
    await updateEvent(db, admin, { eventId: id, title: "Live Jam X", capacity: 2 });
    const ev = await getEvent(db, plain, id);
    expect(ev.title).toBe("Live Jam X");
    expect(ev.seatsLeft).toBe(0);
    expect(ev.venue).toBe("IC Arena");
  });
});

describe("RSVP", () => {
  it("never oversells capacity under concurrent RSVPs", async () => {
    const admin = await member({ role: "admin" });
    const { id } = await createEvent(db, admin, base({ capacity: 3 }));
    await publishEvent(db, admin, id);
    const people = await Promise.all(Array.from({ length: 8 }, () => member()));

    const results = await Promise.allSettled(people.map((p) => rsvp(db, p, { eventId: id, status: "going" })));
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(ok).toHaveLength(3);
    expect(failed).toHaveLength(5);
    expect(failed.every((f) => f.reason instanceof AppError && f.reason.code === "CONFLICT")).toBe(true);

    const going = await db
      .select()
      .from(eventRegistrations)
      .where(and(eq(eventRegistrations.eventId, id), eq(eventRegistrations.status, "going")));
    expect(going).toHaveLength(3);
  });

  it("cancelling an RSVP frees the seat; 'interested' ignores capacity", async () => {
    const admin = await member({ role: "admin" });
    const [a, b, c] = [await member(), await member(), await member()];
    const { id } = await createEvent(db, admin, base({ capacity: 1 }));
    await publishEvent(db, admin, id);

    await rsvp(db, a, { eventId: id, status: "going" });
    await rsvp(db, a, { eventId: id, status: "going" }); // no-op, still one seat used
    await expectCode(rsvp(db, b, { eventId: id, status: "going" }), "CONFLICT");
    expect((await rsvp(db, c, { eventId: id, status: "interested" })).status).toBe("interested");

    await rsvp(db, a, { eventId: id, status: "cancelled" });
    expect((await rsvp(db, b, { eventId: id, status: "going" })).status).toBe("going");
    // "interested" → "going" is also capacity checked
    await expectCode(rsvp(db, c, { eventId: id, status: "going" }), "CONFLICT");

    const ev = await getEvent(db, a, id);
    expect(ev).toMatchObject({ goingCount: 1, interestedCount: 1, seatsLeft: 0, myRsvp: null });
    expect((await getEvent(db, b, id)).myRsvp).toBe("going");
  });

  it("is refused for anyone who is not an active member", async () => {
    const admin = await member({ role: "admin" });
    const { id } = await createEvent(db, admin, base());
    await publishEvent(db, admin, id);
    for (const status of ["pending", "rejected", "removed"] as const) {
      await expectCode(rsvp(db, await member({ status }), { eventId: id, status: "going" }), "FORBIDDEN");
    }
    await expectCode(listEvents(db, await member({ status: "pending" })), "FORBIDDEN");
    expect(await db.select().from(eventRegistrations)).toHaveLength(0);
  });

  it("is refused when registration is closed or the event is over", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    const { id } = await createEvent(db, admin, base());
    await publishEvent(db, admin, id);
    await setRegistrationOpen(db, admin, id, false);
    await expectCode(rsvp(db, plain, { eventId: id, status: "going" }), "CONFLICT");
    await setRegistrationOpen(db, admin, id, true);
    await rsvp(db, plain, { eventId: id, status: "going" });

    const over = await startedEvent(admin.userId, { startsAt: future(-5), endsAt: future(-2) });
    await expectCode(rsvp(db, plain, { eventId: over.id, status: "going" }), "CONFLICT");
    await expectCode(rsvp(db, plain, { eventId: id, status: "maybe" }), "VALIDATION");
  });
});

describe("event teams & verified attendance", () => {
  it("a performer marked attended earns a performance activity; un-marking removes it", async () => {
    const admin = await member({ role: "admin" });
    const singer = await member({ primaryRole: "vocalist" });
    const ev = await startedEvent(admin.userId);
    const { id: pid } = await addParticipant(db, admin, { eventId: ev.id, userId: singer.userId, role: "performer" });
    await expectCode(addParticipant(db, admin, { eventId: ev.id, userId: singer.userId, role: "performer" }), "CONFLICT");
    await expectCode(addParticipant(db, singer, { eventId: ev.id, userId: singer.userId, role: "crew" }), "FORBIDDEN");

    expect(await db.select().from(memberActivities)).toHaveLength(0); // being on the line-up records nothing
    expect(await setParticipantAttended(db, admin, pid, true)).toEqual({ recorded: true });
    await setParticipantAttended(db, admin, pid, true); // idempotent

    const acts = await db.select().from(memberActivities);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({
      userId: singer.userId,
      type: "performance",
      eventId: ev.id,
      durationMinutes: 120,
      verifiedBy: admin.userId,
    });

    const detail = await getEvent(db, singer, ev.id);
    expect(detail.participants.performer).toHaveLength(1);
    expect(detail.participants.performer[0]).toMatchObject({ kind: "member", attended: true, userId: singer.userId });

    await setParticipantAttended(db, admin, pid, false);
    expect(await db.select().from(memberActivities)).toHaveLength(0);
  });

  it("caps counted duration at four hours and maps non-performers to event participation", async () => {
    const admin = await member({ role: "admin" });
    const crew = await member();
    const ev = await startedEvent(admin.userId, { startsAt: future(-30), endsAt: future(-1) });
    const { id: a } = await addParticipant(db, admin, { eventId: ev.id, userId: crew.userId, role: "crew" });
    const { id: b } = await addParticipant(db, admin, { eventId: ev.id, userId: crew.userId, role: "volunteer" });
    await setParticipantAttended(db, admin, a, true);
    await setParticipantAttended(db, admin, b, true);
    let acts = await db.select().from(memberActivities);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ type: "event_participation", durationMinutes: 240 });

    // one of two justifying rows un-marked → activity stays; both → gone
    await setParticipantAttended(db, admin, a, false);
    expect(await db.select().from(memberActivities)).toHaveLength(1);
    await removeParticipant(db, admin, b);
    acts = await db.select().from(memberActivities);
    expect(acts).toHaveLength(0);
  });

  it("a band marked attended credits its current members and the band", async () => {
    const admin = await member({ role: "admin" });
    const [lead, drummer, exMember, outsider] = [await member(), await member(), await member(), await member()];
    const band = await makeBand(lead.userId, [drummer.userId, exMember.userId]);
    await db
      .update(bandMembers)
      .set({ leftAt: new Date() })
      .where(and(eq(bandMembers.bandId, band.id), eq(bandMembers.userId, exMember.userId)));
    const ev = await startedEvent(admin.userId);
    const { id: pid } = await addParticipant(db, admin, { eventId: ev.id, bandId: band.id, role: "performer" });

    await setParticipantAttended(db, admin, pid, true);
    const acts = await db.select().from(memberActivities);
    expect(acts.map((a) => a.userId).sort()).toEqual([lead.userId, drummer.userId].sort());
    expect(acts.every((a) => a.type === "performance" && a.bandId === band.id && a.eventId === ev.id)).toBe(true);
    expect(acts.some((a) => a.userId === exMember.userId || a.userId === outsider.userId)).toBe(false);

    const bandActs = await db.select().from(bandActivities);
    expect(bandActs).toHaveLength(1);
    expect(bandActs[0]).toMatchObject({ bandId: band.id, eventId: ev.id, type: "performance", attendees: 2 });

    const detail = await getEvent(db, outsider, ev.id);
    expect(detail.participants.performer[0]).toMatchObject({ kind: "band", name: "Antimony", bandSlug: "antimony" });
    expect((await listMyEvents(db, drummer.userId)).map((e) => e.id)).toEqual([ev.id]);
    expect(await listMyEvents(db, outsider.userId)).toHaveLength(0);

    await setParticipantAttended(db, admin, pid, false);
    expect(await db.select().from(memberActivities)).toHaveLength(0);
    expect(await db.select().from(bandActivities)).toHaveLength(0);
  });

  it("registrant attendance needs a registration and honours the countEvents setting", async () => {
    const admin = await member({ role: "admin" });
    const fan = await member();
    const stranger = await member();
    const ev = await startedEvent(admin.userId, { endsAt: future(2) });
    await rsvp(db, fan, { eventId: ev.id, status: "going" });

    await expectCode(markRegistrantAttended(db, admin, ev.id, stranger.userId, true), "CONFLICT");
    await expectCode(markRegistrantAttended(db, fan, ev.id, fan.userId, true), "FORBIDDEN");

    expect(await markRegistrantAttended(db, admin, ev.id, fan.userId, true)).toEqual({ recorded: true });
    expect(await db.select().from(memberActivities)).toHaveLength(1);
    const regs = await listEventRegistrations(db, admin, ev.id);
    expect(regs).toHaveLength(1);
    expect(regs[0]).toMatchObject({ userId: fan.userId, status: "going", attended: true });

    await markRegistrantAttended(db, admin, ev.id, fan.userId, false);
    expect(await db.select().from(memberActivities)).toHaveLength(0);

    await updateSettingsSection(db, admin.userId, "activity", { ...DEFAULT_SETTINGS.activity, countEvents: false });
    expect(await markRegistrantAttended(db, admin, ev.id, fan.userId, true)).toEqual({ recorded: false });
    expect(await db.select().from(memberActivities)).toHaveLength(0);
  });

  it("refuses attendance before the event starts or on drafts", async () => {
    const admin = await member({ role: "admin" });
    const p = await member();
    const { id } = await createEvent(db, admin, base());
    const { id: pid } = await addParticipant(db, admin, { eventId: id, userId: p.userId, role: "organizer" });
    await expectCode(setParticipantAttended(db, admin, pid, true), "CONFLICT"); // draft
    await publishEvent(db, admin, id);
    await expectCode(setParticipantAttended(db, admin, pid, true), "CONFLICT"); // not started
    expect(await db.select().from(memberActivities)).toHaveLength(0);
  });

  it("only active members and approved bands can join a team; adding notifies them once", async () => {
    const admin = await member({ role: "admin" });
    const pending = await member({ status: "pending" });
    const good = await member();
    const { id } = await createEvent(db, admin, base());
    await publishEvent(db, admin, id);
    await expectCode(addParticipant(db, admin, { eventId: id, userId: pending.userId }), "CONFLICT");
    await expectCode(addParticipant(db, admin, { eventId: id, userId: "nope" }), "NOT_FOUND");
    await expectCode(addParticipant(db, admin, { eventId: id }), "VALIDATION");
    const band = await makeBand(good.userId, [], "Pending Band");
    await db.update(bands).set({ status: "pending" }).where(eq(bands.id, band.id));
    await expectCode(addParticipant(db, admin, { eventId: id, bandId: band.id }), "CONFLICT");

    const { id: pid } = await addParticipant(db, admin, { eventId: id, userId: good.userId, role: "volunteer" });
    const mine = await db.select().from(notifications).where(eq(notifications.dedupeKey, `event-participant:${pid}`));
    expect(mine.map((n) => n.userId)).toEqual([good.userId]);
    expect((await listMyEvents(db, good.userId, { upcomingOnly: true }))[0]).toMatchObject({ id, teamRole: "volunteer" });
  });

  it("admin listing includes drafts and counts; completion is a one-way door", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    const draft = await createEvent(db, admin, base({ title: "Secret Gig" }));
    const live = await startedEvent(admin.userId);
    await expectCode(listEventsAdmin(db, plain), "FORBIDDEN");
    await expectCode(listEventRegistrations(db, plain, live.id), "FORBIDDEN");
    const all = await listEventsAdmin(db, admin);
    expect(all.map((e) => e.id).sort()).toEqual([draft.id, live.id].sort());
    await completeEvent(db, admin, live.id);
    await expectCode(unpublishEvent(db, admin, live.id), "CONFLICT");
    expect((await listEvents(db, plain, { scope: "past" })).map((e) => e.status)).toEqual(["completed"]);
  });
});
