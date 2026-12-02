import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  announcements,
  bandMembers,
  bands,
  bookingParticipants,
  bookings,
  equipment,
  equipmentMaintenance,
  equipmentRequests,
  notifications,
  pushSubscriptions,
} from "@/db/schema";
import { AppError } from "@/server/errors";
import { notify } from "@/server/notify";
import { flushPushQueue } from "@/server/push";
import {
  archiveAnnouncement,
  createAnnouncement,
  listAnnouncements,
  listAnnouncementsAdmin,
  listBandAnnouncements,
  togglePin,
  updateAnnouncement,
} from "@/server/services/announcements";
import {
  addMaintenanceRecord,
  cancelEquipmentRequest,
  createEquipment,
  decideEquipmentRequest,
  getEquipment,
  listEquipment,
  listEquipmentRequests,
  markIssued,
  markReturned,
  requestEquipment,
  retireEquipment,
  updateEquipment,
} from "@/server/services/equipment";
import {
  deletePushSubscription,
  getPreferences,
  listNotifications,
  markNotificationsRead,
  savePushSubscription,
  sendBookingReminders,
  unreadCount,
  updatePreferences,
} from "@/server/services/notifications";
import { closeDb, db, defaultRoom, member, resetDb } from "../helpers";

const MIN = 60_000;

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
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

async function makeBooking(requestedBy: string, startsInMinutes: number, participants: string[] = [], status: "confirmed" | "pending" | "cancelled" = "confirmed") {
  const room = await defaultRoom();
  const startsAt = new Date(Date.now() + startsInMinutes * MIN);
  const [b] = await db
    .insert(bookings)
    .values({
      roomId: room.id,
      title: "Evening practice",
      type: "individual",
      requestedBy,
      createdBy: requestedBy,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 15 * MIN),
      status,
    })
    .returning();
  for (const userId of new Set([requestedBy, ...participants])) {
    await db.insert(bookingParticipants).values({ bookingId: b!.id, userId });
  }
  return b!;
}

beforeEach(resetDb);
afterAll(closeDb);

/* ─────────────────────────── Announcements ─────────────────────────── */

describe("announcements", () => {
  it("club announcements need announcements.manage and reach every active member once", async () => {
    const admin = await member({ role: "admin" });
    const moderator = await member({ role: "moderator" });
    const plain = await member();
    const pending = await member({ status: "pending" });

    await expectCode(createAnnouncement(db, plain, { title: "Free pizza", body: "lol" }), "FORBIDDEN");
    await expectCode(createAnnouncement(db, admin, { title: "x", body: "" }), "VALIDATION");
    await expectCode(createAnnouncement(db, admin, { title: "Club note", body: "b", scope: "club", bandId: crypto.randomUUID() }), "VALIDATION");

    const { id } = await createAnnouncement(db, moderator, {
      title: "NAAD auditions open",
      body: "Sign up by Friday.",
      priority: "important",
    });
    const rows = await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`));
    expect(rows.map((r) => r.userId).sort()).toEqual([admin.userId, plain.userId].sort());
    expect(rows[0]?.title).toBe("Important: NAAD auditions open");
    expect(rows[0]?.category).toBe("announcement");
    expect(rows.some((r) => r.userId === pending.userId)).toBe(false);

    const feed = await listAnnouncements(db, plain);
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ id, scope: "club", priority: "important", authorId: moderator.userId });
    await expectCode(listAnnouncements(db, pending), "FORBIDDEN");
  });

  it("band announcements are visible only to the band and postable only by its leads", async () => {
    const admin = await member({ role: "admin" });
    const [lead, drummer, outsider] = [await member(), await member(), await member()];
    const band = await makeBand(lead.userId, [drummer.userId]);

    const input = { title: "Setlist locked", body: "Three originals, two covers.", scope: "band", bandId: band.id };
    await expectCode(createAnnouncement(db, drummer, input), "FORBIDDEN"); // plain band member
    await expectCode(createAnnouncement(db, outsider, input), "FORBIDDEN");
    await expectCode(createAnnouncement(db, lead, { ...input, bandId: undefined }), "VALIDATION");

    const { id } = await createAnnouncement(db, lead, input);
    const notes = await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`));
    expect(notes.map((n) => n.userId)).toEqual([drummer.userId]);
    expect(notes[0]?.href).toBe("/bands/antimony");

    expect((await listAnnouncements(db, drummer)).map((a) => a.id)).toEqual([id]);
    expect(await listAnnouncements(db, outsider)).toHaveLength(0);
    expect(await listBandAnnouncements(db, outsider, band.id)).toHaveLength(0);
    expect((await listBandAnnouncements(db, drummer, band.id))[0]).toMatchObject({ id, bandName: "Antimony" });
    expect(await listBandAnnouncements(db, admin, band.id)).toHaveLength(1); // bands.manage

    // co-leaders may post; someone who left the band loses the feed
    await db.update(bandMembers).set({ role: "co_leader" }).where(and(eq(bandMembers.bandId, band.id), eq(bandMembers.userId, drummer.userId)));
    await createAnnouncement(db, drummer, { ...input, title: "Rehearsal moved" });
    await db.update(bandMembers).set({ leftAt: new Date() }).where(and(eq(bandMembers.bandId, band.id), eq(bandMembers.userId, drummer.userId)));
    expect(await listAnnouncements(db, drummer)).toHaveLength(0);
    await expectCode(createAnnouncement(db, drummer, input), "FORBIDDEN");
    // an admin with bands.manage can post on a band's behalf
    await createAnnouncement(db, admin, { ...input, title: "Admin note" });
  });

  it("pins sort first; edit / pin / archive are scoped and archived items leave the feed", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    const lead = await member();
    const band = await makeBand(lead.userId);
    const first = await createAnnouncement(db, admin, { title: "First post", body: "a" });
    const second = await createAnnouncement(db, admin, { title: "Second post", body: "b" });
    const bandPost = await createAnnouncement(db, lead, { title: "Band post", body: "c", scope: "band", bandId: band.id });

    expect((await listAnnouncements(db, plain)).map((a) => a.id)).toEqual([second.id, first.id]);
    await expectCode(togglePin(db, plain, first.id), "FORBIDDEN");
    await expectCode(archiveAnnouncement(db, lead, first.id), "FORBIDDEN"); // band lead ≠ club announcer
    await expectCode(updateAnnouncement(db, plain, { announcementId: bandPost.id, title: "Hijack" }), "FORBIDDEN");

    expect(await togglePin(db, admin, first.id)).toEqual({ pinned: true });
    expect((await listAnnouncements(db, plain)).map((a) => a.id)).toEqual([first.id, second.id]);

    await updateAnnouncement(db, admin, { announcementId: second.id, title: "Second post (edited)" });
    await updateAnnouncement(db, lead, { announcementId: bandPost.id, pinned: true });
    expect((await listAnnouncements(db, plain, { limit: 1 }))[0]?.id).toBe(first.id);

    await archiveAnnouncement(db, admin, first.id);
    await expectCode(updateAnnouncement(db, admin, { announcementId: first.id, title: "Zombie edit" }), "FORBIDDEN");
    expect((await listAnnouncements(db, plain)).map((a) => a.title)).toEqual(["Second post (edited)"]);
    expect(await db.select().from(announcements)).toHaveLength(3); // archived, not deleted
    expect(await listAnnouncementsAdmin(db, admin)).toHaveLength(3);
    expect(await listAnnouncementsAdmin(db, admin, { includeArchived: false })).toHaveLength(2);
    await expectCode(listAnnouncementsAdmin(db, plain), "FORBIDDEN");
  });
});

/* ─────────────────────────── Notifications ─────────────────────────── */

describe("notification centre", () => {
  it("muting a category suppresses it, but membership and admin notices always arrive", async () => {
    const u = await member();
    expect(await getPreferences(db, u.userId)).toMatchObject({ bookings: true, push: false });
    const prefs = await updatePreferences(db, u.userId, { bookings: false, bands: false });
    expect(prefs).toMatchObject({ bookings: false, bands: false, events: true, announcements: true });
    await expectCode(updatePreferences(db, u.userId, { bookings: "nope" }), "VALIDATION");

    await notify(db, { userIds: [u.userId], category: "booking", title: "Booking approved" });
    await notify(db, { userIds: [u.userId], category: "band", title: "Invite" });
    await notify(db, { userIds: [u.userId], category: "event", title: "New event" });
    await notify(db, { userIds: [u.userId], category: "membership", title: "You were suspended" });
    await notify(db, { userIds: [u.userId], category: "admin", title: "Pending approval" });

    const list = await listNotifications(db, u.userId);
    expect(list.map((n) => n.category).sort()).toEqual(["admin", "event", "membership"]);

    // preferences survive for users who never had a row (upsert)
    await db.execute(`DELETE FROM notification_preferences WHERE user_id = '${u.userId}'`);
    expect(await updatePreferences(db, u.userId, { reminders: false })).toMatchObject({ reminders: false, bookings: true });
  });

  it("dedupes on (user, dedupeKey) and never notifies the causer", async () => {
    const [a, b] = [await member(), await member()];
    for (let i = 0; i < 3; i++) {
      await notify(db, {
        userIds: [a.userId, b.userId, a.userId],
        category: "booking",
        title: "Session cancelled",
        dedupeKey: "booking-cancelled:1",
        exceptUserId: b.userId,
      });
    }
    expect(await unreadCount(db, a.userId)).toBe(1);
    expect(await unreadCount(db, b.userId)).toBe(0);
    await notify(db, { userIds: [a.userId], category: "booking", title: "Other", dedupeKey: "booking-cancelled:2" });
    await notify(db, { userIds: [a.userId], category: "booking", title: "No key" });
    await notify(db, { userIds: [a.userId], category: "booking", title: "No key" });
    expect(await unreadCount(db, a.userId)).toBe(4);
  });

  it("marking read only ever touches the caller's own notifications", async () => {
    const [a, b] = [await member(), await member()];
    await notify(db, { userIds: [a.userId, b.userId], category: "admin", title: "one" });
    await notify(db, { userIds: [a.userId, b.userId], category: "admin", title: "two" });
    const bIds = (await listNotifications(db, b.userId)).map((n) => n.id);

    await markNotificationsRead(db, a.userId, bIds); // someone else's ids
    expect(await unreadCount(db, b.userId)).toBe(2);
    await markNotificationsRead(db, a.userId, []); // empty list is not "mark all"
    await markNotificationsRead(db, a.userId, ["not-a-uuid"]);
    expect(await unreadCount(db, a.userId)).toBe(2);

    const aIds = (await listNotifications(db, a.userId)).map((n) => n.id);
    await markNotificationsRead(db, a.userId, [aIds[0]!]);
    expect(await unreadCount(db, a.userId)).toBe(1);
    expect(await listNotifications(db, a.userId, { unreadOnly: true })).toHaveLength(1);
    await markNotificationsRead(db, a.userId);
    expect(await unreadCount(db, a.userId)).toBe(0);
    expect(await unreadCount(db, b.userId)).toBe(2);

    // pagination
    const page1 = await listNotifications(db, b.userId, { limit: 1 });
    const page2 = await listNotifications(db, b.userId, { limit: 1, before: page1[0]!.createdAt });
    expect(page1).toHaveLength(1);
    expect(page2.every((n) => n.id !== page1[0]!.id)).toBe(true);
  });

  it("booking reminders go to every participant exactly once", async () => {
    const [owner, guest, other] = [await member(), await member(), await member()];
    const soon = await makeBooking(owner.userId, 30, [guest.userId]);
    await makeBooking(other.userId, 600); // too far out
    await makeBooking(other.userId, 20, [], "cancelled"); // cancelled bookings get no reminder
    await makeBooking(other.userId, -30); // already started

    expect(await sendBookingReminders(db)).toBe(2);
    expect(await sendBookingReminders(db)).toBe(0);
    const [again1, again2] = await Promise.all([sendBookingReminders(db), sendBookingReminders(db)]);
    expect(again1 + again2).toBe(0);

    const rows = await db.select().from(notifications).where(eq(notifications.dedupeKey, `reminder:${soon.id}`));
    expect(rows.map((r) => r.userId).sort()).toEqual([owner.userId, guest.userId].sort());
    expect(rows[0]).toMatchObject({ category: "reminder", href: `/bookings/${soon.id}` });
    expect(await unreadCount(db, other.userId)).toBe(0);

    // muted reminders are respected
    const muted = await member();
    await updatePreferences(db, muted.userId, { reminders: false });
    await makeBooking(muted.userId, 50);
    expect(await sendBookingReminders(db)).toBe(0);
  });

  it("push subscriptions upsert by endpoint and flushing is skipped without VAPID keys", async () => {
    const [a, b] = [await member(), await member()];
    const sub = { endpoint: "https://push.example.com/send/abc", keys: { p256dh: "key-1", auth: "auth-1" } };
    await expectCode(savePushSubscription(db, a.userId, { ...sub, endpoint: "http://insecure.example.com/x" }), "VALIDATION");
    await expectCode(savePushSubscription(db, a.userId, { endpoint: sub.endpoint }), "VALIDATION");

    const first = await savePushSubscription(db, a.userId, sub);
    const second = await savePushSubscription(db, a.userId, { ...sub, keys: { p256dh: "key-2", auth: "auth-2" } });
    expect(second.id).toBe(first.id);
    let rows = await db.select().from(pushSubscriptions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: a.userId, p256dh: "key-2" });

    // same browser, different account → the endpoint moves, it is not duplicated
    await savePushSubscription(db, b.userId, sub);
    rows = await db.select().from(pushSubscriptions);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.userId).toBe(b.userId);

    await deletePushSubscription(db, a.userId, sub.endpoint); // not a's any more → no-op
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1);

    await updatePreferences(db, b.userId, { push: true });
    await notify(db, { userIds: [b.userId], category: "admin", title: "Hello" });
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    expect(await flushPushQueue(db)).toMatchObject({ skipped: true, sent: 0 });
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, b.userId));
    expect(n?.pushedAt).toBeNull(); // nothing is marked as pushed when push is not configured

    await deletePushSubscription(db, b.userId, sub.endpoint);
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
  });

  it("flushPushQueue claims each notification once, prunes dead endpoints and never throws", async () => {
    const mod = await import("web-push");
    const webpush = (mod as unknown as { default?: typeof mod }).default ?? mod;
    const keys = webpush.generateVAPIDKeys();
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = "mailto:test@dhwani.test";
    try {
      const [pushy, quiet] = [await member(), await member()];
      await updatePreferences(db, pushy.userId, { push: true });
      // 127.0.0.1:9 refuses connections → a delivery failure that must be swallowed
      await savePushSubscription(db, pushy.userId, {
        endpoint: "https://127.0.0.1:9/push/abc",
        keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: "c2VjcmV0c2VjcmV0c2VjcmU" },
      });
      await savePushSubscription(db, quiet.userId, {
        endpoint: "https://127.0.0.1:9/push/quiet",
        keys: { p256dh: webpush.generateVAPIDKeys().publicKey, auth: "c2VjcmV0c2VjcmV0c2VjcmU" },
      });
      await notify(db, { userIds: [pushy.userId, quiet.userId], category: "admin", title: "A" });
      await notify(db, { userIds: [pushy.userId], category: "admin", title: "B" });

      const [r1, r2] = await Promise.all([flushPushQueue(db), flushPushQueue(db)]);
      expect(r1.skipped || r2.skipped).toBe(false);
      expect(r1.claimed + r2.claimed).toBe(2); // only the opted-in user's two, each claimed once
      expect(r1.sent + r2.sent).toBe(0);
      expect((await flushPushQueue(db)).claimed).toBe(0);

      const quietRow = await db.select().from(notifications).where(eq(notifications.userId, quiet.userId));
      expect(quietRow[0]?.pushedAt).toBeNull(); // push preference off → never claimed
    } finally {
      delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      delete process.env.VAPID_PRIVATE_KEY;
      delete process.env.VAPID_SUBJECT;
    }
  });
});

/* ───────────────────────────── Equipment ───────────────────────────── */

describe("equipment inventory", () => {
  const mic = { name: "Shure SM58", category: "microphone", brand: "Shure", quantity: 3, storageLocation: "Rack A" };

  it("only inventory managers can change the inventory", async () => {
    const admin = await member({ role: "admin" });
    const plain = await member();
    await expectCode(createEquipment(db, plain, mic), "FORBIDDEN");
    await expectCode(createEquipment(db, admin, { ...mic, category: "kazoo" }), "VALIDATION");
    await expectCode(createEquipment(db, admin, { ...mic, imageUrl: "javascript:alert(1)" }), "VALIDATION");
    const { id } = await createEquipment(db, admin, mic);
    await expectCode(updateEquipment(db, plain, { equipmentId: id, quantity: 99 }), "FORBIDDEN");
    await expectCode(retireEquipment(db, plain, id), "FORBIDDEN");
    await expectCode(addMaintenanceRecord(db, plain, { equipmentId: id, description: "Fixed it" }), "FORBIDDEN");
    await expectCode(listEquipment(db, await member({ status: "pending" })), "FORBIDDEN");
    await updateEquipment(db, admin, { equipmentId: id, storageLocation: "Rack B" });
    const [row] = await db.select().from(equipment).where(eq(equipment.id, id));
    expect(row).toMatchObject({ storageLocation: "Rack B", quantity: 3, condition: "good", brand: "Shure" }); // untouched fields kept
  });

  it("availability = quantity − approved/issued, and over-requests are rejected", async () => {
    const admin = await member({ role: "admin" });
    const [a, b] = [await member(), await member()];
    const { id } = await createEquipment(db, admin, mic);
    await createEquipment(db, admin, { name: "Cajon", category: "drums", quantity: 1 });

    await expectCode(requestEquipment(db, a, { equipmentId: id, quantity: 4 }), "CONFLICT");
    await expectCode(requestEquipment(db, a, { equipmentId: id, quantity: 0 }), "VALIDATION");
    await expectCode(requestEquipment(db, await member({ status: "pending" }), { equipmentId: id, quantity: 1 }), "FORBIDDEN");

    const r1 = await requestEquipment(db, a, { equipmentId: id, quantity: 2, note: "For the jam" });
    const r2 = await requestEquipment(db, b, { equipmentId: id, quantity: 2 });
    // pending requests don't reduce availability
    const find = async () => (await listEquipment(db, a, { q: "sm58" }))[0]!;
    expect(await find()).toMatchObject({ quantity: 3, available: 3, requestable: true });
    expect(await listEquipment(db, a, { category: "microphone" })).toHaveLength(1);
    expect(await listEquipment(db, a)).toHaveLength(2);

    await expectCode(decideEquipmentRequest(db, a, { requestId: r1.id, decision: "approve" }), "FORBIDDEN");
    await decideEquipmentRequest(db, admin, { requestId: r1.id, decision: "approve" });
    expect((await find()).available).toBe(1);
    // the second request no longer fits
    await expectCode(decideEquipmentRequest(db, admin, { requestId: r2.id, decision: "approve" }), "CONFLICT");
    await expectCode(requestEquipment(db, b, { equipmentId: id, quantity: 2 }), "CONFLICT");
    await decideEquipmentRequest(db, admin, { requestId: r2.id, decision: "reject" });
    await expectCode(decideEquipmentRequest(db, admin, { requestId: r2.id, decision: "approve" }), "CONFLICT");

    // quantity can't drop below what is committed
    await expectCode(updateEquipment(db, admin, { equipmentId: id, quantity: 1 }), "CONFLICT");

    const approved = await db.select().from(notifications).where(eq(notifications.dedupeKey, `equipment-request:${r1.id}:approved`));
    expect(approved.map((n) => n.userId)).toEqual([a.userId]);
  });

  it("concurrent approvals can never over-commit stock", async () => {
    const admin = await member({ role: "admin" });
    const { id } = await createEquipment(db, admin, { ...mic, quantity: 2 });
    const people = await Promise.all(Array.from({ length: 5 }, () => member()));
    const reqs = await Promise.all(people.map((p) => requestEquipment(db, p, { equipmentId: id, quantity: 1 })));
    const results = await Promise.allSettled(
      reqs.map((r) => decideEquipmentRequest(db, admin, { requestId: r.id, decision: "approve" })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const approved = await db.select().from(equipmentRequests).where(eq(equipmentRequests.status, "approved"));
    expect(approved).toHaveLength(2);
  });

  it("runs the pending → approved → issued → returned lifecycle", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const other = await member();
    const { id } = await createEquipment(db, admin, { ...mic, quantity: 1 });
    const available = async () => (await getEquipment(db, a, id)).available;

    const cancelled = await requestEquipment(db, a, { equipmentId: id, quantity: 1 });
    await expectCode(cancelEquipmentRequest(db, other, cancelled.id), "FORBIDDEN");
    await cancelEquipmentRequest(db, a, cancelled.id);
    await expectCode(cancelEquipmentRequest(db, a, cancelled.id), "CONFLICT");

    const r = await requestEquipment(db, a, { equipmentId: id, quantity: 1 });
    await expectCode(markIssued(db, admin, r.id), "CONFLICT"); // not approved yet
    await decideEquipmentRequest(db, admin, { requestId: r.id, decision: "approve" });
    await expectCode(cancelEquipmentRequest(db, a, r.id), "CONFLICT"); // only pending can be self-cancelled
    await expectCode(markReturned(db, admin, r.id), "CONFLICT");
    await expectCode(markIssued(db, a, r.id), "FORBIDDEN");
    expect(await available()).toBe(0);

    await markIssued(db, admin, r.id);
    await markIssued(db, admin, r.id); // idempotent
    expect(await available()).toBe(0);
    await expectCode(requestEquipment(db, other, { equipmentId: id, quantity: 1 }), "CONFLICT");

    await markReturned(db, admin, r.id);
    expect(await available()).toBe(1);
    const [row] = await db.select().from(equipmentRequests).where(eq(equipmentRequests.id, r.id));
    expect(row?.status).toBe("returned");
    expect(row?.issuedAt).toBeInstanceOf(Date);
    expect(row?.returnedAt).toBeInstanceOf(Date);

    // members see only their own requests; managers see everyone's
    await requestEquipment(db, other, { equipmentId: id, quantity: 1 });
    expect(await listEquipmentRequests(db, a)).toHaveLength(2);
    expect(await listEquipmentRequests(db, other)).toHaveLength(1);
    expect(await listEquipmentRequests(db, admin)).toHaveLength(3);
    expect(await listEquipmentRequests(db, admin, { status: "pending" })).toHaveLength(1);
    expect(await listEquipmentRequests(db, admin, { mine: true })).toHaveLength(0);
    expect((await getEquipment(db, other, id)).requests).toHaveLength(1);
    expect((await getEquipment(db, admin, id)).requests).toHaveLength(3);
  });

  it("booking-linked requests must be for the member's own session", async () => {
    const admin = await member({ role: "admin" });
    const [owner, guest, stranger] = [await member(), await member(), await member()];
    const { id } = await createEquipment(db, admin, mic);
    const booking = await makeBooking(owner.userId, 120, [guest.userId]);
    const done = await makeBooking(owner.userId, -300);

    await expectCode(requestEquipment(db, stranger, { equipmentId: id, bookingId: booking.id }), "FORBIDDEN");
    await expectCode(requestEquipment(db, owner, { equipmentId: id, bookingId: crypto.randomUUID() }), "NOT_FOUND");
    await expectCode(requestEquipment(db, owner, { equipmentId: id, bookingId: done.id }), "CONFLICT");
    await requestEquipment(db, owner, { equipmentId: id, bookingId: booking.id });
    await expectCode(requestEquipment(db, owner, { equipmentId: id, bookingId: booking.id }), "CONFLICT"); // duplicate
    await requestEquipment(db, guest, { equipmentId: id, bookingId: booking.id });
    const forBooking = await listEquipmentRequests(db, admin, { bookingId: booking.id });
    expect(forBooking).toHaveLength(2);
    expect(forBooking[0]).toMatchObject({ bookingTitle: "Evening practice", equipmentName: "Shure SM58" });
  });

  it("maintenance updates condition; out-of-service and retired items can't be requested but keep history", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createEquipment(db, admin, mic);
    const pending = await requestEquipment(db, a, { equipmentId: id, quantity: 1 });

    await addMaintenanceRecord(db, admin, { equipmentId: id, description: "Grille dented, capsule rattling", conditionAfter: "out_of_service" });
    await expectCode(requestEquipment(db, a, { equipmentId: id, quantity: 1 }), "CONFLICT");
    await expectCode(decideEquipmentRequest(db, admin, { requestId: pending.id, decision: "approve" }), "CONFLICT");
    expect((await listEquipment(db, a))[0]).toMatchObject({ condition: "out_of_service", requestable: false });
    await addMaintenanceRecord(db, admin, { equipmentId: id, description: "Capsule replaced", conditionAfter: "good" });
    await addMaintenanceRecord(db, admin, { equipmentId: id, description: "Routine clean" }); // no condition change
    let detail = await getEquipment(db, a, id);
    expect(detail.condition).toBe("good");
    expect(detail.maintenance).toHaveLength(3);
    expect(detail.maintenance[0]?.recordedByName).toBe(admin.displayName);

    await retireEquipment(db, admin, id);
    await expectCode(requestEquipment(db, a, { equipmentId: id, quantity: 1 }), "CONFLICT");
    expect(await listEquipment(db, a)).toHaveLength(0); // members no longer see it
    await expectCode(getEquipment(db, a, id), "NOT_FOUND");
    expect(await listEquipment(db, admin)).toHaveLength(1);
    expect(await listEquipment(db, admin, { includeRetired: false })).toHaveLength(0);

    // history survives retirement; the open request was closed and its owner told
    expect(await db.select().from(equipment)).toHaveLength(1);
    expect(await db.select().from(equipmentMaintenance)).toHaveLength(3);
    const [req] = await db.select().from(equipmentRequests).where(eq(equipmentRequests.id, pending.id));
    expect(req?.status).toBe("rejected");
    detail = await getEquipment(db, admin, id);
    expect(detail).toMatchObject({ isActive: false, canManage: true });
    expect(detail.requests).toHaveLength(1);

    await retireEquipment(db, admin, id, true);
    expect(await listEquipment(db, a)).toHaveLength(1);
  });
});
