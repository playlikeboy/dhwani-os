import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { emailDeliveryLogs, users } from "@/db/schema";
import { renderEmail, type EmailPayload } from "./template";

export type QueuedEmail = {
  userId?: string | null;
  to: string;
  subject: string;
  template: string;
  payload: EmailPayload;
  /** Unique per logical email (e.g. `key-handover:<movementId>:<userId>`). Re-queueing is a no-op. */
  dedupeKey: string;
  campaignId?: string | null;
  sendAt?: Date;
};

/** Insert emails into the outbox inside the caller's transaction. Returns ids of newly queued rows. */
export async function enqueueEmails(db: Executor, emails: QueuedEmail[]): Promise<Array<{ id: string; dedupeKey: string }>> {
  if (emails.length === 0) return [];
  const rows = await db
    .insert(emailDeliveryLogs)
    .values(
      emails.map((e) => ({
        userId: e.userId ?? null,
        toEmail: e.to.toLowerCase(),
        subject: e.subject.slice(0, 200),
        template: e.template,
        payload: e.payload as unknown as Record<string, unknown>,
        dedupeKey: e.dedupeKey,
        campaignId: e.campaignId ?? null,
        nextAttemptAt: e.sendAt ?? new Date(),
      })),
    )
    .onConflictDoNothing({ target: emailDeliveryLogs.dedupeKey })
    .returning({ id: emailDeliveryLogs.id, dedupeKey: emailDeliveryLogs.dedupeKey });
  return rows;
}

/** Look up account emails for users (only non-removed accounts). */
export async function emailsFor(db: Executor, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, userIds));
  return new Map(rows.map((r) => [r.id, r.email]));
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

type SendResult = { ok: true; id: string } | { ok: false; error: string; retryable: boolean };

async function sendViaResend(to: string, subject: string, html: string, text: string, idempotencyKey: string): Promise<SendResult> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        // Resend de-duplicates retries carrying the same key for 24h.
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, html, text, reply_to: process.env.EMAIL_REPLY_TO || undefined }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok && json.id) return { ok: true, id: json.id };
    return { ok: false, error: `${res.status} ${json.message ?? res.statusText}`, retryable: res.status === 429 || res.status >= 500 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), retryable: true };
  }
}

const MAX_ATTEMPTS = 5;

/**
 * Deliver due emails. Rows are claimed atomically (FOR UPDATE SKIP LOCKED) so parallel
 * flushes never send the same row twice. Retryable failures back off exponentially;
 * permanent failures are recorded with the provider's error. Never throws.
 */
export async function flushEmailQueue(db: Executor, opts: { limit?: number } = {}) {
  const result = { claimed: 0, sent: 0, failed: 0, skipped: 0, retrying: 0 };
  try {
    if (!emailConfigured()) {
      // Be honest in the log instead of pretending: mark due rows skipped.
      const skipped = await db
        .update(emailDeliveryLogs)
        .set({ status: "skipped", lastError: "Email is not configured (RESEND_API_KEY / EMAIL_FROM)" })
        .where(and(eq(emailDeliveryLogs.status, "queued"), lte(emailDeliveryLogs.nextAttemptAt, new Date())))
        .returning({ id: emailDeliveryLogs.id });
      result.skipped = skipped.length;
      return result;
    }
    const claimed = await db.execute<{
      id: string;
      to_email: string;
      subject: string;
      payload: EmailPayload;
      attempts: number;
      dedupe_key: string;
    }>(sql`
      UPDATE email_delivery_logs SET status = 'sending', attempts = attempts + 1, updated_at = now()
      WHERE id IN (
        SELECT id FROM email_delivery_logs
        WHERE status = 'queued' AND next_attempt_at <= now()
        ORDER BY next_attempt_at
        LIMIT ${opts.limit ?? 50}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, to_email, subject, payload, attempts, dedupe_key
    `);
    result.claimed = claimed.rows.length;
    for (const row of claimed.rows) {
      const { html, text } = renderEmail(row.payload);
      const r = await sendViaResend(row.to_email, row.subject, html, text, row.dedupe_key);
      if (r.ok) {
        result.sent++;
        await db
          .update(emailDeliveryLogs)
          .set({ status: "sent", sentAt: new Date(), providerMessageId: r.id, lastError: null })
          .where(eq(emailDeliveryLogs.id, row.id));
      } else if (r.retryable && row.attempts < MAX_ATTEMPTS) {
        result.retrying++;
        const delayMin = 2 ** row.attempts;
        await db
          .update(emailDeliveryLogs)
          .set({ status: "queued", lastError: r.error, nextAttemptAt: new Date(Date.now() + delayMin * 60_000) })
          .where(eq(emailDeliveryLogs.id, row.id));
      } else {
        result.failed++;
        await db.update(emailDeliveryLogs).set({ status: "failed", lastError: r.error }).where(eq(emailDeliveryLogs.id, row.id));
      }
    }
  } catch (err) {
    console.error("[email] flush failed", err);
  }
  return result;
}

/** Put failed (or skipped) rows back in the queue. Sent rows are never re-sent. */
export async function requeueFailed(db: Executor, ids: string[]) {
  if (ids.length === 0) return 0;
  const rows = await db
    .update(emailDeliveryLogs)
    .set({ status: "queued", nextAttemptAt: new Date(), lastError: null })
    .where(and(inArray(emailDeliveryLogs.id, ids), inArray(emailDeliveryLogs.status, ["failed", "skipped"])))
    .returning({ id: emailDeliveryLogs.id });
  return rows.length;
}
