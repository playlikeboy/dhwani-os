/**
 * Web push delivery, decoupled from the transactions that create notifications.
 *
 * notify() only inserts rows. This flusher later claims rows with pushed_at IS NULL and
 * sends them, so a rolled-back transaction can never push a notification for something
 * that did not happen. Delivery is at-most-once: rows are claimed (pushed_at set) with
 * FOR UPDATE SKIP LOCKED before sending, so concurrent flushes never double-send.
 */
import { inArray, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { pushSubscriptions } from "@/db/schema";

export type PushFlushResult = { skipped: boolean; claimed: number; sent: number; failed: number; pruned: number };

type Claimed = { id: string; user_id: string; title: string; body: string | null; href: string | null };

export function pushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

export async function flushPushQueue(db: Executor, opts: { limit?: number } = {}): Promise<PushFlushResult> {
  const result: PushFlushResult = { skipped: false, claimed: 0, sent: 0, failed: 0, pruned: 0 };
  if (!pushConfigured()) return { ...result, skipped: true };
  try {
    const limit = Math.min(500, Math.max(1, Math.floor(Number(opts.limit) || 100)));
    // web-push is CommonJS: depending on the bundler the API sits on the namespace or on `default`.
    const mod = await import("web-push");
    const webpush = (mod as unknown as { default?: typeof mod }).default ?? mod;
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:admin@localhost",
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
      process.env.VAPID_PRIVATE_KEY!,
    );

    const claimed = await db.execute<Claimed>(sql`
      UPDATE notifications SET pushed_at = now()
      WHERE id IN (
        SELECT n.id FROM notifications n
        JOIN notification_preferences p ON p.user_id = n.user_id AND p.push
        WHERE n.pushed_at IS NULL
          AND n.read_at IS NULL
          AND n.created_at > now() - interval '30 minutes'
          AND EXISTS (SELECT 1 FROM push_subscriptions s WHERE s.user_id = n.user_id)
        ORDER BY n.created_at
        LIMIT ${limit}
        FOR UPDATE OF n SKIP LOCKED
      )
      RETURNING id, user_id, title, body, href`);
    result.claimed = claimed.rows.length;
    if (claimed.rows.length === 0) return result;

    const userIds = [...new Set(claimed.rows.map((r) => r.user_id))];
    const subs = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
    const byUser = new Map<string, typeof subs>();
    for (const s of subs) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);

    const dead = new Set<string>();
    for (const n of claimed.rows) {
      const payload = JSON.stringify({ title: n.title, body: n.body ?? "", url: n.href ?? "/notifications", tag: n.id });
      for (const s of byUser.get(n.user_id) ?? []) {
        if (dead.has(s.id)) continue;
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
            TTL: 60 * 60,
          });
          result.sent++;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) dead.add(s.id);
          else console.error("[push] delivery failed", status ?? err);
          result.failed++;
        }
      }
    }
    if (dead.size > 0) {
      await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, [...dead]));
      result.pruned = dead.size;
    }
  } catch (err) {
    // Push is best-effort: never let it break the request or cron that triggered it.
    console.error("[push] flush failed", err);
  }
  return result;
}
