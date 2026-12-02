import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { emailDeliveryLogs, meetingParticipants, meetingReminders, meetings, notificationPreferences, notifications } from "@/db/schema";
import { addDays, localDateOf } from "@/lib/time";
import {
  cancelMeeting,
  createMeeting,
  getMeeting,
  listMeetingsForUser,
  meetingsAsCalendarEvents,
  publishMeeting,
  rescheduleMeeting,
  rsvpMeeting,
  runMeetingReminders,
  updateMeeting,
} from "@/server/services/meetings";
import { closeDb, db, member as baseMember, resetDb } from "../helpers";

/** Members opted in to email copies, so outbox assertions don't depend on the column default. */
const member = async (opts: Parameters<typeof baseMember>[0] = {}) => {
  const a = await baseMember(opts);
  await db.update(notificationPreferences).set({ email: true }).where(eq(notificationPreferences.userId, a.userId));
  return a;
};

beforeEach(resetDb);
afterAll(closeDb);

const inDays = (n: number) => addDays(localDateOf(new Date()), n);
const base = (over: Record<string, unknown> = {}) => ({
  title: "General body meeting",
  type: "general",
  location: "Music room",
  agenda: "- Fest lineup\n- Budget",
  date: inDays(3),
  startTime: "18:00",
  endTime: "19:00",
  ...over,
});

const notesFor = (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId));
const mailsFor = (userId: string) => db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.userId, userId));
const remindersOf = (meetingId: string) =>
  db.select().from(meetingReminders).where(eq(meetingReminders.meetingId, meetingId));

describe("meetings", () => {
  it("admin creates + publishes; invited members get in-app + email; reminders scheduled", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const b = await member();
    const { id } = await createMeeting(db, admin, base());
    // Draft: nothing sent, not visible to members
    expect(await notesFor(a.userId)).toHaveLength(0);
    await expect(getMeeting(db, a, id)).rejects.toThrow(/not found/);

    const { invited } = await publishMeeting(db, admin, id);
    expect(invited).toBe(3);
    for (const u of [a, b]) {
      const n = await notesFor(u.userId);
      expect(n).toHaveLength(1);
      expect(n[0]!.category).toBe("meeting");
      expect(n[0]!.href).toBe(`/meetings/${id}`);
      expect(await mailsFor(u.userId)).toHaveLength(1);
    }
    expect(await notesFor(admin.userId)).toHaveLength(0); // never notify the actor
    const rem = await remindersOf(id);
    expect(rem.map((r) => r.offsetMinutes).sort((x, y) => x - y)).toEqual([60, 1440]);
    expect(rem.every((r) => r.status === "pending" && r.meetingVersion === 1)).toBe(true);
    const list = await listMeetingsForUser(db, a, { scope: "upcoming" });
    expect(list.map((m) => m.id)).toEqual([id]);
  });

  it("non-admins cannot create or manage", async () => {
    const m = await member();
    await expect(createMeeting(db, m, base())).rejects.toThrow();
    const admin = await member({ role: "admin" });
    const { id } = await createMeeting(db, admin, base({ publish: true }));
    await expect(cancelMeeting(db, m, { meetingId: id, reason: "nope nope" })).rejects.toThrow();
    await expect(rescheduleMeeting(db, m, { meetingId: id, date: inDays(4), startTime: "18:00", endTime: "19:00" })).rejects.toThrow();
  });

  it("selected audience: only participants can see / RSVP", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const outsider = await member();
    const { id } = await createMeeting(db, admin, base({ audience: "selected", participantIds: [a.userId], publish: true }));
    await rsvpMeeting(db, a, { meetingId: id, status: "going" });
    await expect(rsvpMeeting(db, outsider, { meetingId: id, status: "going" })).rejects.toThrow(/invited members/);
    await expect(getMeeting(db, outsider, id)).rejects.toThrow(/not found/);
    expect(await notesFor(outsider.userId)).toHaveLength(0);
    const d = await getMeeting(db, admin, id);
    expect(d.counts).toMatchObject({ going: 1, invited: 1 });
    expect(d.participants?.[0]).toMatchObject({ userId: a.userId, rsvp: "going" });
    // Members don't see the guest list
    expect((await getMeeting(db, a, id)).participants).toBeNull();
  });

  it("RSVP can change; core_team audience resolves by role", async () => {
    const admin = await member({ role: "admin" });
    const mod = await member({ role: "moderator" });
    const plain = await member();
    const { id } = await createMeeting(db, admin, base({ type: "core_team", audience: "core_team", publish: true }));
    const parts = await db.select().from(meetingParticipants).where(eq(meetingParticipants.meetingId, id));
    expect(parts.map((p) => p.userId).sort()).toEqual([admin.userId, mod.userId].sort());
    await rsvpMeeting(db, mod, { meetingId: id, status: "maybe" });
    await rsvpMeeting(db, mod, { meetingId: id, status: "not_going" });
    const d = await getMeeting(db, admin, id);
    expect(d.counts).toMatchObject({ notGoing: 1, maybe: 0 });
    await expect(rsvpMeeting(db, plain, { meetingId: id, status: "going" })).rejects.toThrow();
  });

  it("reschedule bumps version, cancels old reminders, creates new ones, notifies", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createMeeting(db, admin, base({ publish: true }));
    const { version } = await rescheduleMeeting(db, admin, { meetingId: id, date: inDays(5), startTime: "17:00", endTime: "18:30" });
    expect(version).toBe(2);
    const rem = await remindersOf(id);
    expect(rem.filter((r) => r.meetingVersion === 1).every((r) => r.status === "cancelled")).toBe(true);
    expect(rem.filter((r) => r.meetingVersion === 2 && r.status === "pending")).toHaveLength(2);
    const n = await notesFor(a.userId);
    expect(n.some((x) => x.title.startsWith("Rescheduled"))).toBe(true);
    expect((await mailsFor(a.userId)).length).toBe(2);
    await expect(
      rescheduleMeeting(db, admin, { meetingId: id, date: inDays(5), startTime: "17:00", endTime: "18:30" }),
    ).rejects.toThrow(/same time/);
  });

  it("runMeetingReminders sends due reminders once, and never stale ones", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createMeeting(db, admin, base({ date: inDays(2), publish: true }));
    const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
    // Simulate time: 1 day before the meeting (first reminder due, second not)
    const t = new Date(m!.startsAt.getTime() - 1440 * 60_000 + 60_000);
    const first = await runMeetingReminders(db, t);
    expect(first.sent).toBe(1);
    const again = await runMeetingReminders(db, t);
    expect(again.sent).toBe(0);
    const reminderNotes = (await notesFor(a.userId)).filter((n) => n.category === "reminder");
    expect(reminderNotes).toHaveLength(1);
    expect(reminderNotes[0]!.title).toMatch(/tomorrow/);

    // Stale: a reminder row from an old version must not fire
    await db.insert(meetingReminders).values({ meetingId: id, offsetMinutes: 30, meetingVersion: 0, sendAt: new Date(t.getTime() - 1000) });
    const r3 = await runMeetingReminders(db, t);
    expect(r3.sent).toBe(0);
    expect(r3.cancelledStale).toBe(1);
  });

  it("members who said not going aren't reminded", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createMeeting(db, admin, base({ publish: true }));
    await rsvpMeeting(db, a, { meetingId: id, status: "not_going" });
    const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
    await runMeetingReminders(db, new Date(m!.startsAt.getTime() - 30 * 60_000));
    expect((await notesFor(a.userId)).filter((n) => n.category === "reminder")).toHaveLength(0);
  });

  it("cancel cancels pending reminders and tells participants", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createMeeting(db, admin, base({ publish: true }));
    await cancelMeeting(db, admin, { meetingId: id, reason: "Room unavailable" });
    const rem = await remindersOf(id);
    expect(rem.every((r) => r.status === "cancelled")).toBe(true);
    expect((await notesFor(a.userId)).some((n) => n.title.startsWith("Cancelled"))).toBe(true);
    await expect(rsvpMeeting(db, a, { meetingId: id, status: "going" })).rejects.toThrow(/cancelled/);
    const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
    expect((await runMeetingReminders(db, new Date(m!.startsAt.getTime() - 30 * 60_000))).sent).toBe(0);
  });

  it("mandatory meetings reach members who muted meeting notifications", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    await db.update(notificationPreferences).set({ meetings: false }).where(eq(notificationPreferences.userId, a.userId));
    const { id: optional } = await createMeeting(db, admin, base({ publish: true }));
    expect(await notesFor(a.userId)).toHaveLength(0);
    await createMeeting(db, admin, base({ title: "AGM", mandatory: true, publish: true }));
    const n = await notesFor(a.userId);
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toMatch(/Mandatory/);
    void optional;
  });

  it("location change notifies; cosmetic description edit does not", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const { id } = await createMeeting(db, admin, base({ publish: true }));
    const before = (await notesFor(a.userId)).length;
    await updateMeeting(db, admin, { meetingId: id, ...base(), description: "Bring ideas" });
    expect((await notesFor(a.userId)).length).toBe(before);
    await updateMeeting(db, admin, { meetingId: id, ...base(), location: "LH-2" });
    const n = await notesFor(a.userId);
    expect(n.length).toBe(before + 1);
    expect(n.some((x) => /LH-2/.test(x.body ?? ""))).toBe(true);
  });

  it("rejects past times and over-long meetings", async () => {
    const admin = await member({ role: "admin" });
    await expect(createMeeting(db, admin, base({ date: inDays(-1) }))).rejects.toThrow(/passed/);
    await expect(createMeeting(db, admin, base({ startTime: "08:00", endTime: "21:00" }))).rejects.toThrow(/12 hours/);
    // End before start = crosses midnight
    const { id } = await createMeeting(db, admin, base({ startTime: "23:00", endTime: "00:30" }));
    const [m] = await db.select().from(meetings).where(and(eq(meetings.id, id)));
    expect((m!.endsAt.getTime() - m!.startsAt.getTime()) / 60000).toBe(90);
  });

  it("calendar layer shows published meetings to those invited only", async () => {
    const admin = await member({ role: "admin" });
    const a = await member();
    const outsider = await member();
    await createMeeting(db, admin, base({ title: "Draft only" }));
    const { id } = await createMeeting(db, admin, base({ audience: "selected", participantIds: [a.userId], publish: true }));
    const range = { from: new Date(), to: new Date(Date.now() + 10 * 86_400_000) };
    const forA = await meetingsAsCalendarEvents(db, a, range);
    expect(forA.map((e) => e.href)).toEqual([`/meetings/${id}`]);
    expect(forA[0]!.kind).toBe("meeting");
    expect(await meetingsAsCalendarEvents(db, outsider, range)).toHaveLength(0);
  });
});
