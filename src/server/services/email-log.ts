/**
 * Admin view over the email outbox (email_delivery_logs): what was sent, what failed,
 * and a safe retry that never re-sends an email that was already delivered.
 */
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/db";
import { emailDeliveryLogs } from "@/db/schema";
import { emailConfigured, requeueFailed } from "../email/outbox";
import { type Actor, assertCan } from "../actor";
import { audit } from "../audit";
import { invalid } from "../errors";

export const EMAIL_STATUSES = ["queued", "sending", "sent", "failed", "skipped"] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

const listSchema = z.object({
  status: z.enum(EMAIL_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
});

export type EmailLogItem = {
  id: string;
  toEmail: string;
  subject: string;
  template: string;
  status: EmailStatus;
  attempts: number;
  lastError: string | null;
  campaignId: string | null;
  createdAt: Date;
  sentAt: Date | null;
  nextAttemptAt: Date;
};

export async function listEmailLogs(db: Executor, actor: Actor, input: unknown = {}) {
  assertCan(actor, "communications.send");
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) throw invalid("Invalid filters.");
  const f = parsed.data;
  const where = and(
    f.status ? eq(emailDeliveryLogs.status, f.status) : undefined,
    f.q
      ? or(ilike(emailDeliveryLogs.toEmail, `%${f.q}%`), ilike(emailDeliveryLogs.subject, `%${f.q}%`))
      : undefined,
  );
  const [items, [{ total } = { total: 0 }]] = await Promise.all([
    db
      .select({
        id: emailDeliveryLogs.id,
        toEmail: emailDeliveryLogs.toEmail,
        subject: emailDeliveryLogs.subject,
        template: emailDeliveryLogs.template,
        status: emailDeliveryLogs.status,
        attempts: emailDeliveryLogs.attempts,
        lastError: emailDeliveryLogs.lastError,
        campaignId: emailDeliveryLogs.campaignId,
        createdAt: emailDeliveryLogs.createdAt,
        sentAt: emailDeliveryLogs.sentAt,
        nextAttemptAt: emailDeliveryLogs.nextAttemptAt,
      })
      .from(emailDeliveryLogs)
      .where(where)
      .orderBy(desc(emailDeliveryLogs.createdAt), desc(emailDeliveryLogs.id))
      .limit(f.limit)
      .offset(f.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(emailDeliveryLogs).where(where),
  ]);
  return { items: items as EmailLogItem[], total };
}

export async function emailLogCounts(db: Executor, actor: Actor) {
  assertCan(actor, "communications.send");
  const rows = await db
    .select({ status: emailDeliveryLogs.status, n: sql<number>`count(*)::int` })
    .from(emailDeliveryLogs)
    .groupBy(emailDeliveryLogs.status);
  const counts = Object.fromEntries(EMAIL_STATUSES.map((s) => [s, 0])) as Record<EmailStatus, number>;
  for (const r of rows) counts[r.status] = r.n;
  const [{ last24 } = { last24: 0 }] = await db
    .select({ last24: sql<number>`count(*)::int` })
    .from(emailDeliveryLogs)
    .where(and(eq(emailDeliveryLogs.status, "sent"), sql`${emailDeliveryLogs.sentAt} > now() - interval '24 hours'`));
  return { counts, sentLast24h: last24, configured: emailConfigured() };
}

const retrySchema = z.union([z.object({ all: z.literal(true) }), z.object({ ids: z.array(z.uuid()).min(1).max(500) })]);

/**
 * Put failed/skipped emails back in the queue. `sent` rows are never touched, and each
 * row keeps its dedupe key + provider idempotency key, so nobody gets a duplicate.
 */
export async function retryFailedEmails(db: Executor, actor: Actor, input: unknown) {
  assertCan(actor, "communications.send");
  const parsed = retrySchema.safeParse(input);
  if (!parsed.success) throw invalid("Choose which emails to retry.");
  let ids: string[];
  if ("all" in parsed.data) {
    const rows = await db
      .select({ id: emailDeliveryLogs.id })
      .from(emailDeliveryLogs)
      .where(inArray(emailDeliveryLogs.status, ["failed", "skipped"]))
      .limit(5000);
    ids = rows.map((r) => r.id);
  } else {
    ids = parsed.data.ids;
  }
  if (!emailConfigured()) throw invalid("Email isn’t configured on this server (RESEND_API_KEY / EMAIL_FROM), so a retry would fail again.");
  const requeued = await requeueFailed(db, ids);
  await audit(db, {
    actorId: actor.userId,
    action: "email.retry",
    entityType: "email_delivery_logs",
    metadata: { requested: ids.length, requeued },
  });
  return { requeued };
}
