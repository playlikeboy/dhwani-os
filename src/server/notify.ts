import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { clubMemberships, memberPermissions, notificationPreferences, notifications, rolePermissions } from "@/db/schema";
import type { Permission } from "@/lib/permissions";

export type NotificationCategory = "booking" | "band" | "event" | "announcement" | "reminder" | "membership" | "admin";

const PREF_COLUMN = {
  booking: notificationPreferences.bookings,
  band: notificationPreferences.bands,
  event: notificationPreferences.events,
  announcement: notificationPreferences.announcements,
  reminder: notificationPreferences.reminders,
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
  if (notice.category in PREF_COLUMN) {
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
