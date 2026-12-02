import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { clubMemberships, memberPermissions, notificationPreferences, notifications, rolePermissions } from "@/db/schema";
import type { Permission } from "@/lib/permissions";
import { emailsFor, enqueueEmails } from "@/server/email/outbox";
import type { EmailPayload } from "@/server/email/template";

export type NotificationCategory =
  | "booking"
  | "band"
  | "event"
  | "announcement"
  | "reminder"
  | "membership"
  | "admin"
  | "key"
  | "equipment"
  | "meeting";

const PREF_COLUMN = {
  booking: notificationPreferences.bookings,
  band: notificationPreferences.bands,
  event: notificationPreferences.events,
  announcement: notificationPreferences.announcements,
  reminder: notificationPreferences.reminders,
  key: notificationPreferences.keys,
  equipment: notificationPreferences.equipment,
  meeting: notificationPreferences.meetings,
} as const;

export type Notice = {
  userIds: string[];
  category: NotificationCategory;
  title: string;
  body?: string;
  href?: string;
  /** Same (user, dedupeKey) is only ever delivered once. */
  dedupeKey?: string;
  /** Never notify the person who caused the event. */
  exceptUserId?: string;
  /**
   * Security / mandatory notices (keys handed to you, urgent announcements, removal…):
   * delivered even when the member muted the category. Use sparingly.
   */
  critical?: boolean;
  /**
   * Also send an email (queued in the same transaction, delivered by the outbox).
   * `true` renders a default template from title/body/href.
   */
  email?: true | Partial<EmailPayload> & { subject?: string };
};

/**
 * Insert in-app notifications inside the caller's transaction. Honors per-user category
 * preferences (membership + admin notices are always delivered). Push delivery happens
 * out-of-band from rows where pushed_at IS NULL (see src/server/push.ts), so a rolled
 * back transaction can never push a notification for something that didn't happen.
 */
export async function notify(db: Executor, notice: Notice): Promise<void> {
  let ids = [...new Set(notice.userIds)].filter((id) => id !== notice.exceptUserId);
  if (ids.length === 0) return;
  if (!notice.critical && notice.category in PREF_COLUMN) {
    const col = PREF_COLUMN[notice.category as keyof typeof PREF_COLUMN];
    const muted = await db
      .select({ userId: notificationPreferences.userId })
      .from(notificationPreferences)
      .where(and(inArray(notificationPreferences.userId, ids), eq(col, false)));
    const mutedSet = new Set(muted.map((m) => m.userId));
    ids = ids.filter((id) => !mutedSet.has(id));
  }
  if (ids.length === 0) return;
  await db
    .insert(notifications)
    .values(
      ids.map((userId) => ({
        userId,
        category: notice.category,
        title: notice.title,
        body: notice.body ?? null,
        href: notice.href ?? null,
        dedupeKey: notice.dedupeKey ?? null,
      })),
    )
    .onConflictDoNothing();

  if (notice.email) {
    const extra = notice.email === true ? {} : notice.email;
    // Email honours the member's "Email me too" preference unless the notice is critical.
    let emailIds = ids;
    if (!notice.critical) {
      const optedOut = await db
        .select({ userId: notificationPreferences.userId })
        .from(notificationPreferences)
        .where(and(inArray(notificationPreferences.userId, ids), eq(notificationPreferences.email, false)));
      const out = new Set(optedOut.map((r) => r.userId));
      emailIds = ids.filter((id) => !out.has(id));
    }
    const addresses = await emailsFor(db, emailIds);
    const key = notice.dedupeKey ?? `${notice.category}:${notice.title}:${Date.now()}`;
    await enqueueEmails(
      db,
      emailIds.flatMap((userId) => {
        const to = addresses.get(userId);
        if (!to) return [];
        return [
          {
            userId,
            to,
            subject: extra.subject ?? notice.title,
            template: notice.category,
            dedupeKey: `${key}:${userId}`,
            payload: {
              eyebrow: extra.eyebrow ?? notice.category.toUpperCase(),
              title: extra.title ?? notice.title,
              body: extra.body ?? notice.body ?? "",
              details: extra.details,
              tone: extra.tone,
              cta: extra.cta ?? (notice.href ? { label: "Open in Dhwani OS", href: notice.href } : undefined),
              footerNote: extra.footerNote,
            },
          },
        ];
      }),
    );
  }
}

/** Active members holding a permission (through role or explicit grant). */
export async function usersWithPermission(db: Executor, permission: Permission): Promise<string[]> {
  const rows = await db
    .select({ userId: clubMemberships.userId })
    .from(clubMemberships)
    .where(
      and(
        eq(clubMemberships.status, "active"),
        sql`(
          ${clubMemberships.role} = 'super_admin'
          OR EXISTS (SELECT 1 FROM ${rolePermissions} rp WHERE rp.role = ${clubMemberships.role} AND rp.permission_key = ${permission})
          OR EXISTS (SELECT 1 FROM ${memberPermissions} mp WHERE mp.user_id = ${clubMemberships.userId} AND mp.permission_key = ${permission} AND mp.granted)
        ) AND NOT EXISTS (SELECT 1 FROM ${memberPermissions} mp2 WHERE mp2.user_id = ${clubMemberships.userId} AND mp2.permission_key = ${permission} AND NOT mp2.granted AND ${clubMemberships.role} <> 'super_admin')`,
      ),
    );
  return rows.map((r) => r.userId);
}

export async function markRead(db: Executor, userId: string, ids?: string[]) {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids && ids.length > 0 ? inArray(notifications.id, ids) : undefined,
      ),
    );
}
