import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  announcementAcknowledgements,
  announcements,
  auditLogs,
  bandMembers,
  bands,
  emailCampaignRecipients,
  emailCampaigns,
  emailDeliveryLogs,
  moderationActions,
  notifications,
  userProfiles,
} from "@/db/schema";
import {
  acknowledgeAnnouncement,
  acknowledgementSummary,
  createAnnouncement,
  fanOutAnnouncement,
  listAnnouncements,
  listImportantAnnouncements,
  runAnnouncementFanout,
} from "@/server/services/announcements";
import {
  cancelCampaign,
  countRecipients,
  getCampaign,
  previewCampaign,
  refreshCampaignStatus,
  resolveAudience,
  retryFailedDeliveries,
  runScheduledCampaigns,
  saveDraft,
  scheduleCampaign,
  sendCampaignNow,
  sendTestEmail,
} from "@/server/services/campaigns";
import { AppError } from "@/server/errors";
import { closeDb, createUser, db, member } from "../helpers";
import { resetDb } from "../helpers";

beforeEach(resetDb);
afterAll(closeDb);

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

async function makeBand(createdBy: string, leaderId: string, memberIds: string[] = [], status: "approved" | "pending" = "approved") {
  const [b] = await db
    .insert(bands)
    .values({ name: `Band ${Math.random().toString(36).slice(2, 7)}`, slug: `b-${crypto.randomUUID().slice(0, 8)}`, description: "d", primaryGenre: "Rock", status, createdBy })
    .returning();
  await db.insert(bandMembers).values([
    { bandId: b!.id, userId: leaderId, role: "leader" },
    ...memberIds.map((userId) => ({ bandId: b!.id, userId, role: "member" as const })),
  ]);
  return b!;
}

/** The cast: one of each membership state. */
async function cast() {
  const admin = await member({ role: "admin", name: "Admin A" });
  const mod = await member({ role: "moderator", name: "Mod M" });
  const active1 = await createUser({ name: "Active One" });
  const active2 = await createUser({ name: "Active Two" });
  const pending = await createUser({ name: "Pending P", status: "pending" });
  const rejected = await createUser({ name: "Rejected R", status: "rejected" });
  const removed = await createUser({ name: "Removed X", status: "removed" });
  const suspended = await createUser({ name: "Suspended S" });
  await db.insert(moderationActions).values({ userId: suspended, type: "suspension", reason: "spam", createdBy: admin.userId });
  const expiredSusp = await createUser({ name: "Was Suspended" });
  await db.insert(moderationActions).values({
    userId: expiredSusp,
    type: "suspension",
    reason: "old",
    createdBy: admin.userId,
    startsAt: new Date(Date.now() - 10 * 86_400_000),
    endsAt: new Date(Date.now() - 86_400_000),
  });
  return { admin, mod, active1, active2, pending, rejected, removed, suspended, expiredSusp };
}

const ids = (list: { userId: string }[]) => list.map((r) => r.userId).sort();

describe("campaign audiences", () => {
  it("resolves every group and never includes rejected, removed or suspended members", async () => {
    const c = await cast();
    const bad = [c.rejected, c.removed, c.suspended];
    const activeAll = [c.admin.userId, c.mod.userId, c.active1, c.active2, c.expiredSusp].sort();

    const all = await resolveAudience(db, { audience: "all_active" });
    expect(ids(all)).toEqual(activeAll);

    const registered = await resolveAudience(db, { audience: "all_registered" });
    expect(ids(registered)).toEqual([...activeAll, c.pending].sort());

    const core = await resolveAudience(db, { audience: "core_team" });
    expect(ids(core)).toEqual([c.admin.userId, c.mod.userId].sort());

    await db.update(userProfiles).set({ entryYear: 2024 }).where(sql`${userProfiles.userId} IN (${c.active1}, ${c.suspended}, ${c.pending})`);
    const k24 = await resolveAudience(db, { audience: "academic_year", audienceYear: 2024 });
    expect(ids(k24)).toEqual([c.active1]);

    const band = await makeBand(c.admin.userId, c.active1, [c.active2, c.suspended]);
    await makeBand(c.admin.userId, c.suspended, [], "approved");
    await makeBand(c.admin.userId, c.mod.userId, [], "pending"); // pending band: leader not a "band leader" yet
    const leaders = await resolveAudience(db, { audience: "band_leaders" });
    expect(ids(leaders)).toEqual([c.active1]);
    const inBand = await resolveAudience(db, { audience: "bands", audienceBandIds: [band.id] });
    expect(ids(inBand)).toEqual([c.active1, c.active2].sort());

    const picked = await resolveAudience(db, { audience: "selected", selectedUserIds: [c.active2, ...bad, c.pending] });
    expect(ids(picked)).toEqual([c.active2]);

    for (const list of [all, registered, core, k24, leaders, inBand, picked]) {
      for (const b of bad) expect(list.some((r) => r.userId === b)).toBe(false);
    }
  });

  it("count is exact and admin-only", async () => {
    const c = await cast();
    expect((await countRecipients(db, c.admin, { audience: "all_active" })).count).toBe(5);
    const plain = await member();
    await expectCode(countRecipients(db, plain, { audience: "all_active" }), "FORBIDDEN");
    await expectCode(countRecipients(db, c.mod, { audience: "all_active" }), "FORBIDDEN"); // moderators lack communications.send
  });
});

describe("campaign compose + send", () => {
  it("preview renders the branded template and escapes HTML / scripts", async () => {
    const admin = await member({ role: "admin" });
    const { html } = previewCampaign(admin, {
      subject: "Jam <b>night</b>",
      body: "# Hello\n\n- one\n- **two**\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1)) [good](https://dhwani.in)",
    });
    expect(html).toContain("Dhwani OS");
    expect(html).toContain("<h1");
    expect(html).toContain("<li");
    expect(html).toContain("<strong>two</strong>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/href="javascript:/);
    expect(html).toContain('href="https://dhwani.in/"');
    expect(html).toContain("Jam &lt;b&gt;night&lt;/b&gt;");
  });

  it("test email goes only to the admin and is not counted as a delivery", async () => {
    const c = await cast();
    const { id } = await saveDraft(db, c.admin, { subject: "Hello club", body: "Hi", audience: { audience: "all_active" } });
    const res = await sendTestEmail(db, c.admin, { campaignId: id });
    expect(res.to).toBe(c.admin.email);
    const rows = await db.select().from(emailDeliveryLogs);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.toEmail).toBe(c.admin.email.toLowerCase());
    expect(rows[0]!.subject).toBe("[TEST] Hello club");
    expect(rows[0]!.campaignId).toBeNull();
    const [camp] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, id));
    expect(camp!.status).toBe("draft");
  });

  it("sendNow queues exactly one individually addressed email per eligible recipient, once", async () => {
    const c = await cast();
    const { id } = await saveDraft(db, c.admin, { subject: "Meeting Friday", body: "Be there", audience: { audience: "all_registered" } });
    const { count } = await countRecipients(db, c.admin, { audience: "all_registered" });
    expect(count).toBe(6);
    await expectCode(sendCampaignNow(db, c.admin, { campaignId: id, expectedCount: count + 1 }), "CONFLICT");
    const res = await sendCampaignNow(db, c.admin, { campaignId: id, expectedCount: count });
    expect(res.recipientCount).toBe(6);

    const rows = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.campaignId, id));
    expect(rows).toHaveLength(6);
    // One address per row, no shared/BCC rows, each unique
    for (const r of rows) expect(r.toEmail).not.toMatch(/[,;]/);
    expect(new Set(rows.map((r) => r.toEmail)).size).toBe(6);
    const recipients = await db.select().from(emailCampaignRecipients).where(eq(emailCampaignRecipients.campaignId, id));
    expect(recipients.every((r) => r.deliveryLogId)).toBe(true);
    const forbiddenIds = new Set([c.rejected, c.removed, c.suspended]);
    expect(rows.some((r) => r.userId && forbiddenIds.has(r.userId))).toBe(false);

    // A second send is refused; nothing new queued
    await expectCode(sendCampaignNow(db, c.admin, { campaignId: id, expectedCount: count }), "CONFLICT");
    expect(await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.campaignId, id))).toHaveLength(6);
    const [camp] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, id));
    expect(camp!.status).toBe("sending");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, id));
    expect(logs.map((l) => l.action)).toEqual(expect.arrayContaining(["campaign.create", "campaign.send"]));
  });

  it("selected audience drops ineligible picks at send time", async () => {
    const c = await cast();
    const { id } = await saveDraft(db, c.admin, {
      subject: "For you two",
      body: "x",
      audience: { audience: "selected", selectedUserIds: [c.active1, c.active2, c.rejected] },
    });
    // active2 gets suspended after drafting
    await db.insert(moderationActions).values({ userId: c.active2, type: "suspension", reason: "x", createdBy: c.admin.userId });
    const res = await sendCampaignNow(db, c.admin, { campaignId: id, expectedCount: 1 });
    expect(res.recipientCount).toBe(1);
    const rows = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.campaignId, id));
    expect(rows.map((r) => r.userId)).toEqual([c.active1]);
  });

  it("retry re-queues only failed deliveries and status reflects outcomes", async () => {
    const c = await cast();
    const { id } = await saveDraft(db, c.admin, { subject: "Status check", body: "B", audience: { audience: "core_team" } });
    await sendCampaignNow(db, c.admin, { campaignId: id, expectedCount: 2 });
    await expectCode(retryFailedDeliveries(db, c.admin, { campaignId: id }), "CONFLICT");
    const rows = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.campaignId, id));
    await db.update(emailDeliveryLogs).set({ status: "sent", sentAt: new Date() }).where(eq(emailDeliveryLogs.id, rows[0]!.id));
    await db.update(emailDeliveryLogs).set({ status: "failed", lastError: "550 mailbox" }).where(eq(emailDeliveryLogs.id, rows[1]!.id));
    expect(await refreshCampaignStatus(db, id)).toBe("partially_failed");
    const detail = await getCampaign(db, c.admin, id);
    expect(detail.sentCount).toBe(1);
    expect(detail.failedCount).toBe(1);
    expect(detail.recipients.find((r) => r.status === "failed")?.lastError).toBe("550 mailbox");

    const { requeued } = await retryFailedDeliveries(db, c.admin, { campaignId: id });
    expect(requeued).toBe(1);
    const after = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.campaignId, id));
    expect(after.find((r) => r.id === rows[0]!.id)!.status).toBe("sent");
    expect(after.find((r) => r.id === rows[1]!.id)!.status).toBe("queued");
    expect(after).toHaveLength(2);
    expect(await refreshCampaignStatus(db, id)).toBe("sending");
  });

  it("scheduled campaigns go out once via runScheduledCampaigns; cancelled ones never", async () => {
    const c = await cast();
    const now = new Date();
    const { id } = await saveDraft(db, c.admin, { subject: "Later", body: "x", audience: { audience: "core_team" } });
    await expectCode(scheduleCampaign(db, c.admin, { campaignId: id, scheduledAt: new Date(now.getTime() + 10_000) }, now), "VALIDATION");
    await scheduleCampaign(db, c.admin, { campaignId: id, scheduledAt: new Date(now.getTime() + 3_600_000) }, now);
    const { id: cancelled } = await saveDraft(db, c.admin, { subject: "Nope", body: "x", audience: { audience: "core_team" } });
    await scheduleCampaign(db, c.admin, { campaignId: cancelled, scheduledAt: new Date(now.getTime() + 3_600_000) }, now);
    await cancelCampaign(db, c.admin, { campaignId: cancelled });

    expect((await runScheduledCampaigns(db, now)).started).toBe(0);
    const later = new Date(now.getTime() + 2 * 3_600_000);
    const [a, b] = await Promise.all([runScheduledCampaigns(db, later), runScheduledCampaigns(db, later)]);
    expect(a.started + b.started).toBe(1);
    expect((await runScheduledCampaigns(db, later)).started).toBe(0);
    const rows = await db.select().from(emailDeliveryLogs);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.campaignId === id)).toBe(true);
  });
});

describe("important announcements", () => {
  it("urgent announcement: fan-out once, critical in-app + email, even when muted", async () => {
    const c = await cast();
    await db.execute(sql`UPDATE notification_preferences SET announcements = false WHERE user_id = ${c.active1}`);
    const { id } = await createAnnouncement(db, c.admin, { title: "Room flooded", body: "Do not enter", priority: "urgent", requiresAck: true });
    const notes = await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`));
    expect(notes.some((n) => n.userId === c.active1)).toBe(true);
    expect(notes[0]!.title).toBe("Urgent: Room flooded");
    const emails = await db.select().from(emailDeliveryLogs);
    expect(emails.length).toBe(notes.length);
    // Second fan-out attempts are no-ops
    expect(await db.transaction((tx) => fanOutAnnouncement(tx, id))).toBe(false);
    expect((await runAnnouncementFanout(db)).delivered).toBe(0);
    expect(await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`))).toHaveLength(notes.length);
    expect(await db.select().from(emailDeliveryLogs)).toHaveLength(emails.length);
  });

  it("urgent / email announcements need communications.send", async () => {
    const c = await cast();
    await expectCode(createAnnouncement(db, c.mod, { title: "Alarm!!", body: "x", priority: "urgent" }), "FORBIDDEN");
    await expectCode(createAnnouncement(db, c.mod, { title: "Mail it", body: "x", sendEmail: true }), "FORBIDDEN");
    await createAnnouncement(db, c.mod, { title: "Important thing", body: "x", priority: "important" });
  });

  it("scheduled announcements fan out when due, exactly once; expiry hides them from the feed", async () => {
    const c = await cast();
    const now = new Date();
    const { id } = await createAnnouncement(
      db,
      c.admin,
      { title: "Mandatory meeting", body: "LH-1 at 6", priority: "important", startsAt: new Date(now.getTime() + 3_600_000), expiresAt: new Date(now.getTime() + 5 * 3_600_000) },
      now,
    );
    expect(await db.select().from(notifications)).toHaveLength(0);
    const viewer = await (await import("../helpers")).actorFor(c.active1);
    expect(await listImportantAnnouncements(db, viewer)).toHaveLength(0); // not started
    const later = new Date(now.getTime() + 2 * 3_600_000);
    const [r1, r2] = await Promise.all([runAnnouncementFanout(db, later), runAnnouncementFanout(db, later)]);
    expect(r1.delivered + r2.delivered).toBe(1);
    const notes = await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`));
    expect(notes.length).toBe(5); // 6 active minus author
    expect(await db.select().from(emailDeliveryLogs)).toHaveLength(0); // important, no sendEmail → no email
    // expire it
    await db.update(announcements).set({ startsAt: new Date(now.getTime() - 3_600_000), expiresAt: new Date(now.getTime() - 60_000) }).where(eq(announcements.id, id));
    expect((await listAnnouncements(db, viewer)).some((a) => a.id === id)).toBe(false);
    expect((await listAnnouncements(db, viewer, { includeExpired: true })).some((a) => a.id === id)).toBe(true);
  });

  it("core-team announcements reach only the core team", async () => {
    const c = await cast();
    const { id } = await createAnnouncement(db, c.admin, { title: "Core sync", body: "x", audience: "core_team" });
    const notes = await db.select().from(notifications).where(eq(notifications.dedupeKey, `announcement:${id}`));
    expect(notes.map((n) => n.userId)).toEqual([c.mod.userId]);
    const viewer = await (await import("../helpers")).actorFor(c.active1);
    expect((await listAnnouncements(db, viewer)).some((a) => a.id === id)).toBe(false);
  });

  it("acknowledgements are recorded once and summarised for admins", async () => {
    const c = await cast();
    const { id } = await createAnnouncement(db, c.admin, { title: "Read the rules", body: "x", priority: "important", requiresAck: true });
    const viewer = await (await import("../helpers")).actorFor(c.active1);
    let list = await listImportantAnnouncements(db, viewer);
    expect(list[0]).toMatchObject({ id, acknowledged: false, requiresAck: true });
    await acknowledgeAnnouncement(db, viewer, id);
    await acknowledgeAnnouncement(db, viewer, id);
    list = await listImportantAnnouncements(db, viewer);
    expect(list[0]!.acknowledged).toBe(true);
    expect(await db.select().from(announcementAcknowledgements).where(and(eq(announcementAcknowledgements.announcementId, id)))).toHaveLength(1);
    const summary = await acknowledgementSummary(db, c.admin, id);
    expect(summary.acked.map((a) => a.userId)).toEqual([c.active1]);
    expect(summary.targetCount).toBe(6);
  });
});
