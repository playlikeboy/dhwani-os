/**
 * Notification centre: listing, read state, per-category preferences, web-push
 * subscriptions and the booking reminder job.
 */
import { and, desc, eq, gt, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import { bookingParticipants, bookings, notificationPreferences, notifications, pushSubscriptions } from "@/db/schema";
import { notificationPreferencesSchema, pushSubscriptionSchema } from "@/lib/validation/community";
import { formatTime } from "@/lib/time";
import { invalid } from "../errors";
import { markRead, notify } from "../notify";
import { getSettings } from "../settings";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  throw invalid(res.error.issues[0]?.message ?? "Invalid input.");
}

export type NotificationItem = {
  id: string;
  category: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export async function listNotifications(
  db: Executor,
  userId: string,
  opts: { limit?: number; before?: Date; unreadOnly?: boolean } = {},
): Promise<NotificationItem[]> {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(opts.limit) || 30)));
  return db
    .select({
      id: notifications.id,
      category: notifications.category,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        opts.before instanceof Date && !Number.isNaN(opts.before.getTime())
          ? lt(notifications.createdAt, opts.before)
          : undefined,
        opts.unreadOnly ? isNull(notifications.readAt) : undefined,
      ),
    )
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);
}

export async function unreadCount(db: Executor, userId: string): Promise<number> {
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return n;
}

/** Mark the given notifications (or all, when no ids are passed) as read — only ever the caller's own. */
export async function markNotificationsRead(db: Executor, userId: string, ids?: string[]): Promise<void> {
  if (ids !== undefined) {
    const clean = [...new Set(ids)].filter((id) => typeof id === "string" && UUID_RE.test(id)).slice(0, 500);
    if (clean.length === 0) return; // an explicit empty / invalid list must not become "mark all"
    await markRead(db, userId, clean);
    return;
  }
  await markRead(db, userId);
}

export type NotificationPreferences = {
  bookings: boolean;
  bands: boolean;
  events: boolean;
  announcements: boolean;
  reminders: boolean;
  keys: boolean;
  equipment: boolean;
  meetings: boolean;
  push: boolean;
  email: boolean;
};

const DEFAULT_PREFS: NotificationPreferences = {
  bookings: true,
  bands: true,
  events: true,
  announcements: true,
  reminders: true,
  keys: true,
  equipment: true,
  meetings: true,
  push: false,
  email: true,
};

export async function getPreferences(db: Executor, userId: string): Promise<NotificationPreferences> {
  const [row] = await db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId));
  if (!row) return { ...DEFAULT_PREFS };
  const { bookings: b, bands, events, announcements, reminders, keys, equipment, meetings, push, email } = row;
  return { bookings: b, bands, events, announcements, reminders, keys, equipment, meetings, push, email };
}

export async function updatePreferences(db: Executor, userId: string, input: unknown): Promise<NotificationPreferences> {
  const patch = parse(notificationPreferencesSchema, input);
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<NotificationPreferences>;
  await db
    .insert(notificationPreferences)
    .values({ userId, ...defined })
    .onConflictDoUpdate({
      target: notificationPreferences.userId,
      set: { ...defined, updatedAt: new Date() },
    });
  return getPreferences(db, userId);
}

/* ───────────────────────────── Web push ───────────────────────────── */

/** Store (or re-own) a browser push subscription. An endpoint belongs to exactly one user. */
export async function savePushSubscription(db: Executor, userId: string, input: unknown): Promise<{ id: string }> {
  const data = parse(pushSubscriptionSchema, input);
  const [row] = await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint: data.endpoint, p256dh: data.keys.p256dh, auth: data.keys.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId, p256dh: data.keys.p256dh, auth: data.keys.auth },
    })
    .returning({ id: pushSubscriptions.id });
  return row!;
}

export async function deletePushSubscription(db: Executor, userId: string, endpoint: string): Promise<void> {
  if (typeof endpoint !== "string" || endpoint.length === 0) return;
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function hasPushSubscription(db: Executor, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .limit(1);
  return Boolean(row);
}

/* ─────────────────────────── Reminder job ─────────────────────────── */

/**
 * Remind everyone on a confirmed booking that starts within the configured lead time.
 * Idempotent: (user, reminder:<bookingId>) is unique, so re-running — or running from
 * two cron invocations at once — never sends a second reminder.
 * Returns the number of reminders newly created.
 */
export async function sendBookingReminders(db: DB, now = new Date()): Promise<number> {
  const settings = await getSettings(db);
  const horizon = new Date(now.getTime() + settings.notifications.reminderMinutesBefore * 60_000);
  const due = await db
    .select({ id: bookings.id, title: bookings.title, startsAt: bookings.startsAt, requestedBy: bookings.requestedBy })
    .from(bookings)
    .where(and(eq(bookings.status, "confirmed"), gt(bookings.startsAt, now), lte(bookings.startsAt, horizon)));
  if (due.length === 0) return 0;

  const parts = await db
    .select({ bookingId: bookingParticipants.bookingId, userId: bookingParticipants.userId })
    .from(bookingParticipants)
    .where(
      inArray(
        bookingParticipants.bookingId,
        due.map((d) => d.id),
      ),
    );
  const byBooking = new Map<string, Set<string>>();
  for (const d of due) byBooking.set(d.id, new Set([d.requestedBy]));
  for (const p of parts) byBooking.get(p.bookingId)?.add(p.userId);

  let created = 0;
  for (const b of due) {
    const dedupeKey = `reminder:${b.id}`;
    const count = async () => {
      const [{ n } = { n: 0 }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(notifications)
        .where(eq(notifications.dedupeKey, dedupeKey));
      return n;
    };
    const before = await count();
    await notify(db, {
      userIds: [...(byBooking.get(b.id) ?? [])],
      category: "reminder",
      title: `Starting soon: ${b.title}`,
      body: `Your music room session starts at ${formatTime(b.startsAt)}. Remember to check in.`,
      href: `/bookings/${b.id}`,
      dedupeKey,
    });
    created += (await count()) - before;
  }
  return created;
}

/* ───────────────────────────── Bell ───────────────────────────── */

export type NotificationSummary = {
  unread: number;
  items: Array<Omit<NotificationItem, "readAt" | "createdAt"> & { readAt: string | null; createdAt: string }>;
};

/** Unread count for the signed-in member (bell badge). */
export const getUnreadCount = unreadCount;

/** Everything the nav bell needs in one round trip. */
export async function getNotificationSummary(db: Executor, userId: string, limit = 8): Promise<NotificationSummary> {
  const [unread, items] = await Promise.all([unreadCount(db, userId), listNotifications(db, userId, { limit })]);
  return {
    unread,
    items: items.map((n) => ({
      ...n,
      body: n.body && n.body.length > 140 ? `${n.body.slice(0, 137)}…` : n.body,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      createdAt: n.createdAt.toISOString(),
    })),
  };
}
