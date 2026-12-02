import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emailDeliveryLogs, notificationPreferences, notifications, pushSubscriptions } from "@/db/schema";
import { enqueueEmails, flushEmailQueue, requeueFailed } from "@/server/email/outbox";
import { notify } from "@/server/notify";
import { flushPushQueue } from "@/server/push";
import { emailLogCounts, listEmailLogs, retryFailedEmails } from "@/server/services/email-log";
import { getNotificationSummary, markNotificationsRead, savePushSubscription, updatePreferences } from "@/server/services/notifications";
import { closeDb, createUser, db, member, resetDb } from "../helpers";

const sendNotification = vi.fn();
vi.mock("web-push", () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...a: unknown[]) => sendNotification(...a) },
  setVapidDetails: vi.fn(),
  sendNotification: (...a: unknown[]) => sendNotification(...a),
}));

const ENV_KEYS = ["RESEND_API_KEY", "EMAIL_FROM", "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  await resetDb();
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  sendNotification.mockReset();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
});
afterAll(closeDb);

function configureEmail() {
  process.env.RESEND_API_KEY = "re_test";
  process.env.EMAIL_FROM = "Dhwani <noreply@dhwani.test>";
}

const inbox = (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId));
const outbox = (userId: string) => db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.userId, userId));

describe("in-app notifications", () => {
  it("delivers to recipients, skips the actor, and powers the bell summary", async () => {
    const [a, b] = [await createUser(), await createUser()];
    await notify(db, { userIds: [a, b], category: "booking", title: "Booking approved", body: "x".repeat(300), href: "/bookings/1", exceptUserId: b });
    expect(await inbox(a)).toHaveLength(1);
    expect(await inbox(b)).toHaveLength(0);
    const summary = await getNotificationSummary(db, a);
    expect(summary.unread).toBe(1);
    expect(summary.items[0]!.title).toBe("Booking approved");
    expect(summary.items[0]!.body!.length).toBeLessThanOrEqual(140);
    await markNotificationsRead(db, a);
    expect((await getNotificationSummary(db, a)).unread).toBe(0);
  });

  it("respects muted categories, but critical notices always arrive", async () => {
    const a = await createUser();
    await updatePreferences(db, a, { keys: false, bookings: false });
    await notify(db, { userIds: [a], category: "booking", title: "muted" });
    await notify(db, { userIds: [a], category: "key", title: "also muted" });
    expect(await inbox(a)).toHaveLength(0);
    await notify(db, { userIds: [a], category: "key", title: "Keys handed to you", critical: true, email: true, dedupeKey: "k1" });
    expect((await inbox(a)).map((n) => n.title)).toEqual(["Keys handed to you"]);
    expect(await outbox(a)).toHaveLength(1);
  });

  it("dedupeKey prevents duplicates in-app and in the email outbox", async () => {
    const a = await createUser();
    for (let i = 0; i < 3; i++) {
      await notify(db, { userIds: [a], category: "event", title: "New event", dedupeKey: "event-published:1", email: true });
    }
    expect(await inbox(a)).toHaveLength(1);
    expect(await outbox(a)).toHaveLength(1);
    const again = await enqueueEmails(db, [
      { userId: a, to: "x@y.z", subject: "s", template: "t", payload: { title: "t", body: "" }, dedupeKey: "event-published:1:" + a },
    ]);
    expect(again).toHaveLength(0);
  });
});

describe("email delivery", () => {
  async function queueOne(userId: string, key = "k") {
    await notify(db, { userIds: [userId], category: "booking", title: "Booking approved", dedupeKey: key, email: true });
    const [row] = await outbox(userId);
    return row!;
  }

  it("marks emails skipped (not silently dropped) when email isn't configured", async () => {
    delete process.env.RESEND_API_KEY;
    const a = await createUser();
    const row = await queueOne(a);
    const r = await flushEmailQueue(db);
    expect(r.skipped).toBe(1);
    const [after] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, row.id));
    expect(after!.status).toBe("skipped");
    expect(after!.lastError).toMatch(/not configured/);
  });

  it("sends with an idempotency key and records the provider id", async () => {
    configureEmail();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "msg_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const a = await createUser({ email: "rahul@dhwani.test" });
    const row = await queueOne(a, "booking-decided:1");
    const r = await flushEmailQueue(db);
    expect(r.sent).toBe(1);
    const [call] = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(call![0]).toBe("https://api.resend.com/emails");
    const headers = call![1].headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe(`booking-decided:1:${a}`);
    const body = JSON.parse(String(call![1].body));
    expect(body.to).toEqual(["rahul@dhwani.test"]);
    expect(body.html).toContain("Booking approved");
    const [after] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, row.id));
    expect(after).toMatchObject({ status: "sent", providerMessageId: "msg_1", attempts: 1 });
    // A second flush sends nothing
    expect((await flushEmailQueue(db)).claimed).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries transient failures with backoff, fails permanently on 4xx", async () => {
    configureEmail();
    const [a, b] = [await createUser(), await createUser()];
    const transient = await queueOne(a, "t");
    const permanent = await queueOne(b, "p");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const to = JSON.parse(String(init.body)).to[0];
        return to === transient.toEmail
          ? new Response(JSON.stringify({ message: "upstream" }), { status: 503 })
          : new Response(JSON.stringify({ message: "invalid to" }), { status: 422 });
      }),
    );
    const r = await flushEmailQueue(db);
    expect(r).toMatchObject({ retrying: 1, failed: 1, sent: 0 });
    const [t] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, transient.id));
    expect(t!.status).toBe("queued");
    expect(t!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 60_000);
    expect(t!.lastError).toMatch(/503/);
    const [p] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, permanent.id));
    expect(p!.status).toBe("failed");
    // Not due yet → nothing claimed
    expect((await flushEmailQueue(db)).claimed).toBe(0);
  });

  it("network errors are retryable", async () => {
    configureEmail();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNRESET"))));
    const a = await createUser();
    const row = await queueOne(a);
    expect((await flushEmailQueue(db)).retrying).toBe(1);
    const [after] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, row.id));
    expect(after!.status).toBe("queued");
  });

  it("requeueFailed / admin retry never re-sends delivered emails", async () => {
    configureEmail();
    const admin = await member({ role: "admin" });
    const [a, b] = [await createUser(), await createUser()];
    const ok = await queueOne(a, "ok");
    const bad = await queueOne(b, "bad");
    await db.update(emailDeliveryLogs).set({ status: "sent", sentAt: new Date() }).where(eq(emailDeliveryLogs.id, ok.id));
    await db.update(emailDeliveryLogs).set({ status: "failed", lastError: "x" }).where(eq(emailDeliveryLogs.id, bad.id));
    expect(await requeueFailed(db, [ok.id, bad.id])).toBe(1);
    const [okAfter] = await db.select().from(emailDeliveryLogs).where(eq(emailDeliveryLogs.id, ok.id));
    expect(okAfter!.status).toBe("sent");

    await db.update(emailDeliveryLogs).set({ status: "failed" }).where(eq(emailDeliveryLogs.id, bad.id));
    const res = await retryFailedEmails(db, admin, { all: true });
    expect(res.requeued).toBe(1);
    const counts = await emailLogCounts(db, admin);
    expect(counts.counts).toMatchObject({ sent: 1, queued: 1, failed: 0 });
    const list = await listEmailLogs(db, admin, { status: "sent" });
    expect(list.total).toBe(1);
  });

  it("email log is admin-only", async () => {
    const m = await member();
    await expect(listEmailLogs(db, m, {})).rejects.toThrow();
    await expect(retryFailedEmails(db, m, { all: true })).rejects.toThrow();
  });
});

describe("web push", () => {
  const sub = { endpoint: "https://push.example.com/abc", keys: { p256dh: "p", auth: "a" } };

  it("registers a subscription (https only, re-owned on conflict)", async () => {
    const [a, b] = [await createUser(), await createUser()];
    await savePushSubscription(db, a, sub);
    await savePushSubscription(db, b, sub);
    const rows = await db.select().from(pushSubscriptions);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.userId).toBe(b);
    await expect(savePushSubscription(db, a, { ...sub, endpoint: "http://insecure.example.com/x" })).rejects.toThrow();
  });

  it("delivers with the notification link, at most once, and prunes expired subscriptions", async () => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    const a = await createUser();
    await savePushSubscription(db, a, sub);
    await savePushSubscription(db, a, { ...sub, endpoint: "https://push.example.com/gone" });
    await db.update(notificationPreferences).set({ push: true }).where(eq(notificationPreferences.userId, a));
    await notify(db, { userIds: [a], category: "key", title: "Did you receive the keys?", href: "/keys?confirm=1" });
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint.endsWith("/gone")) throw Object.assign(new Error("gone"), { statusCode: 410 });
      return {};
    });
    const r = await flushPushQueue(db);
    expect(r).toMatchObject({ claimed: 1, sent: 1, failed: 1, pruned: 1 });
    const payload = JSON.parse(sendNotification.mock.calls.find((c) => !String(c[0].endpoint).endsWith("/gone"))![1]);
    expect(payload).toMatchObject({ title: "Did you receive the keys?", url: "/keys?confirm=1" });
    const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, a));
    expect(subs.map((s) => s.endpoint)).toEqual([sub.endpoint]);
    // Already pushed → not sent again
    expect((await flushPushQueue(db)).claimed).toBe(0);
  });

  it("does not push to members who turned push off", async () => {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    const a = await createUser();
    await savePushSubscription(db, a, sub);
    await db.update(notificationPreferences).set({ push: false }).where(eq(notificationPreferences.userId, a));
    await notify(db, { userIds: [a], category: "booking", title: "x" });
    expect((await flushPushQueue(db)).claimed).toBe(0);
    const [n] = await db.select().from(notifications).where(and(eq(notifications.userId, a)));
    expect(n!.pushedAt).toBeNull();
  });
});
