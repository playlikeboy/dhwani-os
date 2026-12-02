/**
 * Admin bulk email ("communications"). Campaigns are composed as restricted Markdown,
 * previewed through the branded template, and sent as one individually addressed email
 * per recipient through the transactional outbox — never BCC, never synchronously.
 *
 * Eligibility is enforced on the server at send time: rejected, removed and currently
 * suspended members are never emailed, whatever the admin picked.
 */
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import { emailCampaignRecipients, emailCampaigns, emailDeliveryLogs, userProfiles, users } from "@/db/schema";
import {
  campaignDraftSchema,
  campaignIdSchema,
  LARGE_SEND_THRESHOLD,
  previewSchema,
  scheduleSchema,
  sendNowSchema,
  type AudienceInput,
  audienceSchema,
  audienceBaseSchema,
} from "@/lib/validation/communications";
import { formatDateTime } from "@/lib/time";
import { assertCan, type Actor } from "../actor";
import { audit } from "../audit";
import { enqueueEmails, requeueFailed } from "../email/outbox";
import { renderEmail, type EmailPayload } from "../email/template";
import { conflict, invalid, notFound } from "../errors";

type Campaign = typeof emailCampaigns.$inferSelect;
type Audience = z.output<typeof audienceSchema>;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path.at(-1) ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the form.", fields);
}

/* ───────────────────────────── Audience ───────────────────────────── */

/**
 * SQL predicate (on alias `cm` = club_memberships) for people who may receive club email.
 * `includePending` widens "active" to "active or pending" (the all_registered group).
 * Suspension / removal through moderation_actions always excludes.
 */
function eligibleSql(includePending: boolean): SQL {
  const statuses = includePending ? sql`('active','pending')` : sql`('active')`;
  return sql`cm.status IN ${statuses}
    AND NOT EXISTS (
      SELECT 1 FROM moderation_actions ma
      WHERE ma.user_id = cm.user_id
        AND ma.type IN ('suspension','removal')
        AND ma.reversed_at IS NULL
        AND ma.starts_at <= now() + interval '2 minutes'
        AND (ma.ends_at IS NULL OR ma.ends_at > now())
    )`;
}

export type Recipient = { userId: string; email: string; name: string };

/** Exact list of eligible recipients for an audience. `selected` uses explicit user ids. */
export async function resolveAudience(db: Executor, raw: AudienceInput | Audience): Promise<Recipient[]> {
  const a = audienceBaseSchema.parse(raw);
  let filter: SQL;
  switch (a.audience) {
    case "all_active":
      filter = eligibleSql(false);
      break;
    case "all_registered":
      filter = eligibleSql(true);
      break;
    case "academic_year":
      filter = sql`${eligibleSql(false)} AND up.entry_year = ${a.audienceYear ?? -1}`;
      break;
    case "core_team":
      filter = sql`${eligibleSql(false)} AND cm.role IN ('super_admin','admin','moderator')`;
      break;
    case "band_leaders":
      filter = sql`${eligibleSql(false)} AND EXISTS (
        SELECT 1 FROM band_members bm JOIN bands b ON b.id = bm.band_id
        WHERE bm.user_id = cm.user_id AND bm.left_at IS NULL AND bm.role IN ('leader','co_leader')
          AND b.status = 'approved')`;
      break;
    case "bands": {
      if (a.audienceBandIds.length === 0) return [];
      const ids = sql.join(
        a.audienceBandIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      filter = sql`${eligibleSql(false)} AND EXISTS (
        SELECT 1 FROM band_members bm WHERE bm.user_id = cm.user_id AND bm.left_at IS NULL AND bm.band_id IN (${ids}))`;
      break;
    }
    case "selected": {
      if (a.selectedUserIds.length === 0) return [];
      const ids = sql.join(
        a.selectedUserIds.map((id) => sql`${id}`),
        sql`, `,
      );
      filter = sql`${eligibleSql(false)} AND cm.user_id IN (${ids})`;
      break;
    }
  }
  const rows = await db.execute<{ user_id: string; email: string; name: string }>(sql`
    SELECT u.id AS user_id, lower(u.email) AS email, coalesce(up.display_name, u.name) AS name
    FROM club_memberships cm
    JOIN users u ON u.id = cm.user_id
    LEFT JOIN user_profiles up ON up.user_id = cm.user_id
    WHERE ${filter}
    ORDER BY name
  `);
  // One email per address, even if (unexpectedly) two accounts share one.
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const r of rows.rows) {
    if (seen.has(r.email)) continue;
    seen.add(r.email);
    out.push({ userId: r.user_id, email: r.email, name: r.name });
  }
  return out;
}

export async function countRecipients(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "communications.send");
  const a = parse(audienceSchema, raw);
  const list = await resolveAudience(db, a);
  return { count: list.length, large: list.length > LARGE_SEND_THRESHOLD, sample: list.slice(0, 8).map((r) => r.name) };
}

/* ───────────────────────────── Rendering ───────────────────────────── */

function campaignPayload(subject: string, body: string): EmailPayload {
  return {
    eyebrow: "Official · Dhwani",
    title: subject || "(no subject)",
    body,
    footerNote: "You're receiving this because you're a registered member of Dhwani, the music society of BIT Mesra.",
  };
}

/** Branded HTML exactly as recipients will see it. Body is sanitised by the restricted Markdown renderer. */
export function previewCampaign(actor: Actor, raw: unknown): { html: string; text: string } {
  assertCan(actor, "communications.send");
  const p = parse(previewSchema, raw);
  return renderEmail(campaignPayload(p.subject, p.body));
}

/* ───────────────────────────── Drafts ───────────────────────────── */

async function lockCampaign(tx: Executor, id: string): Promise<Campaign> {
  const [c] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, id)).for("update");
  if (!c) throw notFound("Campaign");
  return c;
}

const EDITABLE = new Set<Campaign["status"]>(["draft", "scheduled"]);

/** Create or update a draft. Selected members are stored as (unsent) recipient rows. */
export async function saveDraft(db: DB, actor: Actor, raw: unknown): Promise<{ id: string }> {
  assertCan(actor, "communications.send");
  const d = parse(campaignDraftSchema, raw);
  return db.transaction(async (tx) => {
    const values = {
      subject: d.subject,
      body: d.body,
      audience: d.audience.audience,
      audienceYear: d.audience.audience === "academic_year" ? (d.audience.audienceYear ?? null) : null,
      audienceBandIds: d.audience.audience === "bands" ? d.audience.audienceBandIds : [],
      updatedAt: new Date(),
    };
    let id: string;
    if (d.campaignId) {
      const c = await lockCampaign(tx, d.campaignId);
      if (!EDITABLE.has(c.status)) throw conflict("This campaign has already been sent and can't be edited.");
      await tx.update(emailCampaigns).set(values).where(eq(emailCampaigns.id, c.id));
      id = c.id;
    } else {
      const [row] = await tx
        .insert(emailCampaigns)
        .values({ ...values, createdBy: actor.userId })
        .returning({ id: emailCampaigns.id });
      id = row!.id;
    }
    // Selection for "selected" audiences lives in the recipients table until send.
    await tx.delete(emailCampaignRecipients).where(eq(emailCampaignRecipients.campaignId, id));
    if (d.audience.audience === "selected") {
      const picked = await resolveAudience(tx, d.audience);
      if (picked.length) {
        await tx
          .insert(emailCampaignRecipients)
          .values(picked.map((r) => ({ campaignId: id, userId: r.userId, email: r.email })))
          .onConflictDoNothing();
      }
    }
    await audit(tx, {
      actorId: actor.userId,
      action: d.campaignId ? "campaign.update" : "campaign.create",
      entityType: "email_campaign",
      entityId: id,
      metadata: { subject: d.subject, audience: d.audience.audience },
    });
    return { id };
  });
}

async function audienceOf(tx: Executor, c: Campaign): Promise<Audience> {
  let selectedUserIds: string[] = [];
  if (c.audience === "selected") {
    const rows = await tx
      .select({ userId: emailCampaignRecipients.userId })
      .from(emailCampaignRecipients)
      .where(eq(emailCampaignRecipients.campaignId, c.id));
    selectedUserIds = rows.map((r) => r.userId);
  }
  return {
    audience: c.audience as Audience["audience"],
    audienceYear: c.audienceYear,
    audienceBandIds: c.audienceBandIds,
    selectedUserIds,
  };
}

/** Exact current recipient count for a saved campaign. */
export async function campaignRecipientCount(db: Executor, actor: Actor, campaignId: string) {
  assertCan(actor, "communications.send");
  const [c] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, campaignId));
  if (!c) throw notFound("Campaign");
  if (!EDITABLE.has(c.status)) return { count: c.recipientCount, large: c.recipientCount > LARGE_SEND_THRESHOLD };
  const list = await resolveAudience(db, await audienceOf(db, c));
  return { count: list.length, large: list.length > LARGE_SEND_THRESHOLD };
}

/** Test email to the signed-in admin's own address only. */
export async function sendTestEmail(db: DB, actor: Actor, raw: unknown): Promise<{ to: string }> {
  assertCan(actor, "communications.send");
  const { campaignId } = parse(campaignIdSchema, raw);
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, campaignId));
    if (!c) throw notFound("Campaign");
    await enqueueEmails(tx, [
      {
        userId: actor.userId,
        to: actor.email,
        subject: `[TEST] ${c.subject}`,
        template: "campaign_test",
        payload: campaignPayload(c.subject, c.body),
        // Unique per click; deliberately NOT tied to the campaign so it never counts as a delivery.
        dedupeKey: `campaign-test:${c.id}:${actor.userId}:${Date.now()}`,
        campaignId: null,
      },
    ]);
    await audit(tx, { actorId: actor.userId, action: "campaign.test_send", entityType: "email_campaign", entityId: c.id });
    return { to: actor.email };
  });
}

export async function scheduleCampaign(db: DB, actor: Actor, raw: unknown, now = new Date()) {
  assertCan(actor, "communications.send");
  const { campaignId, scheduledAt } = parse(scheduleSchema, raw);
  if (scheduledAt.getTime() < now.getTime() + 60_000) throw invalid("Pick a time at least a minute from now.", { scheduledAt: "Too soon" });
  if (scheduledAt.getTime() > now.getTime() + 90 * 86_400_000) throw invalid("Schedule within the next 90 days.");
  return db.transaction(async (tx) => {
    const c = await lockCampaign(tx, campaignId);
    if (!EDITABLE.has(c.status)) throw conflict("This campaign has already been sent.");
    await tx.update(emailCampaigns).set({ status: "scheduled", scheduledAt, updatedAt: new Date() }).where(eq(emailCampaigns.id, c.id));
    await audit(tx, {
      actorId: actor.userId,
      action: "campaign.schedule",
      entityType: "email_campaign",
      entityId: c.id,
      metadata: { scheduledAt: scheduledAt.toISOString() },
    });
    return { scheduledAt };
  });
}

export async function cancelCampaign(db: DB, actor: Actor, raw: unknown) {
  assertCan(actor, "communications.send");
  const { campaignId } = parse(campaignIdSchema, raw);
  return db.transaction(async (tx) => {
    const c = await lockCampaign(tx, campaignId);
    if (!EDITABLE.has(c.status)) throw conflict("Only drafts and scheduled campaigns can be cancelled.");
    await tx.update(emailCampaigns).set({ status: "cancelled", updatedAt: new Date() }).where(eq(emailCampaigns.id, c.id));
    await audit(tx, { actorId: actor.userId, action: "campaign.cancel", entityType: "email_campaign", entityId: c.id });
  });
}

/* ───────────────────────────── Sending ───────────────────────────── */

/**
 * Freeze recipients and queue one email per person. Runs inside the caller's transaction
 * with the campaign row locked. Delivery happens out of band (after() / cron).
 */
async function dispatch(tx: Executor, c: Campaign, actorId: string, expectedCount?: number) {
  const recipients = await resolveAudience(tx, await audienceOf(tx, c));
  if (expectedCount !== undefined && recipients.length !== expectedCount) {
    throw conflict(`The recipient count changed to ${recipients.length}. Review and confirm again.`);
  }
  // Drop the draft selection; re-insert the frozen, eligible list.
  await tx.delete(emailCampaignRecipients).where(eq(emailCampaignRecipients.campaignId, c.id));
  if (recipients.length === 0) {
    await tx
      .update(emailCampaigns)
      .set({ status: "failed", recipientCount: 0, startedAt: new Date(), finishedAt: new Date(), updatedAt: new Date() })
      .where(eq(emailCampaigns.id, c.id));
    await audit(tx, { actorId, action: "campaign.send_empty", entityType: "email_campaign", entityId: c.id });
    return { recipientCount: 0 };
  }
  const payload = campaignPayload(c.subject, c.body);
  const queued = await enqueueEmails(
    tx,
    recipients.map((r) => ({
      userId: r.userId,
      to: r.email,
      subject: c.subject,
      template: "campaign",
      payload,
      dedupeKey: `campaign:${c.id}:${r.userId}`,
      campaignId: c.id,
    })),
  );
  const logByUser = new Map(queued.map((q) => [q.dedupeKey.split(":")[2]!, q.id]));
  await tx.insert(emailCampaignRecipients).values(
    recipients.map((r) => ({ campaignId: c.id, userId: r.userId, email: r.email, deliveryLogId: logByUser.get(r.userId) ?? null })),
  );
  await tx
    .update(emailCampaigns)
    .set({
      status: "sending",
      recipientCount: recipients.length,
      sentCount: 0,
      failedCount: 0,
      startedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(emailCampaigns.id, c.id));
  await audit(tx, {
    actorId,
    action: "campaign.send",
    entityType: "email_campaign",
    entityId: c.id,
    metadata: { recipientCount: recipients.length, audience: c.audience, subject: c.subject },
  });
  return { recipientCount: recipients.length };
}

export async function sendCampaignNow(db: DB, actor: Actor, raw: unknown) {
  assertCan(actor, "communications.send");
  const { campaignId, expectedCount } = parse(sendNowSchema, raw);
  return db.transaction(async (tx) => {
    const c = await lockCampaign(tx, campaignId);
    if (!EDITABLE.has(c.status)) throw conflict("This campaign has already been sent.");
    return dispatch(tx, c, actor.userId, expectedCount);
  });
}

/** Cron: send scheduled campaigns that are due, then refresh in-flight statuses. */
export async function runScheduledCampaigns(db: DB, now = new Date()) {
  const due = await db
    .select({ id: emailCampaigns.id })
    .from(emailCampaigns)
    .where(and(eq(emailCampaigns.status, "scheduled"), sql`${emailCampaigns.scheduledAt} <= ${now}`));
  let started = 0;
  for (const { id } of due) {
    try {
      await db.transaction(async (tx) => {
        const [c] = await tx
          .select()
          .from(emailCampaigns)
          .where(and(eq(emailCampaigns.id, id), eq(emailCampaigns.status, "scheduled")))
          .for("update", { skipLocked: true });
        if (!c) return; // already picked up by a parallel run
        await dispatch(tx, c, c.createdBy);
        started++;
      });
    } catch (err) {
      console.error("[campaigns] scheduled send failed", id, err);
    }
  }
  const inflight = await db.select({ id: emailCampaigns.id }).from(emailCampaigns).where(eq(emailCampaigns.status, "sending"));
  for (const c of inflight) await refreshCampaignStatus(db, c.id);
  return { started, refreshed: inflight.length };
}

/** Derive campaign status + counts from its outbox rows. */
export async function refreshCampaignStatus(db: Executor, campaignId: string) {
  const [agg] = await db
    .select({
      total: sql<number>`count(*)::int`,
      sent: sql<number>`count(*) FILTER (WHERE ${emailDeliveryLogs.status} = 'sent')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${emailDeliveryLogs.status} IN ('failed','skipped'))::int`,
      pending: sql<number>`count(*) FILTER (WHERE ${emailDeliveryLogs.status} IN ('queued','sending'))::int`,
    })
    .from(emailDeliveryLogs)
    .where(eq(emailDeliveryLogs.campaignId, campaignId));
  const [c] = await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, campaignId));
  if (!c || !agg || !["sending", "sent", "partially_failed", "failed"].includes(c.status) || agg.total === 0) return c?.status;
  const status: Campaign["status"] =
    agg.pending > 0 ? "sending" : agg.failed === 0 ? "sent" : agg.sent === 0 ? "failed" : "partially_failed";
  await db
    .update(emailCampaigns)
    .set({
      status,
      sentCount: agg.sent,
      failedCount: agg.failed,
      finishedAt: agg.pending > 0 ? null : (c.finishedAt ?? new Date()),
      updatedAt: new Date(),
    })
    .where(eq(emailCampaigns.id, campaignId));
  return status;
}

/** Re-queue only this campaign's failed deliveries. Already-sent people are never emailed again. */
export async function retryFailedDeliveries(db: DB, actor: Actor, raw: unknown) {
  assertCan(actor, "communications.send");
  const { campaignId } = parse(campaignIdSchema, raw);
  return db.transaction(async (tx) => {
    const c = await lockCampaign(tx, campaignId);
    if (c.status === "draft" || c.status === "scheduled" || c.status === "cancelled") throw conflict("This campaign hasn't been sent.");
    const failed = await tx
      .select({ id: emailDeliveryLogs.id })
      .from(emailDeliveryLogs)
      .where(and(eq(emailDeliveryLogs.campaignId, c.id), inArray(emailDeliveryLogs.status, ["failed", "skipped"])));
    if (failed.length === 0) throw conflict("There are no failed deliveries to retry.");
    const n = await requeueFailed(
      tx,
      failed.map((f) => f.id),
    );
    await tx.update(emailCampaigns).set({ status: "sending", finishedAt: null, updatedAt: new Date() }).where(eq(emailCampaigns.id, c.id));
    await audit(tx, { actorId: actor.userId, action: "campaign.retry_failed", entityType: "email_campaign", entityId: c.id, metadata: { requeued: n } });
    return { requeued: n };
  });
}

/* ───────────────────────────── Reads ───────────────────────────── */

export async function listCampaigns(db: Executor, actor: Actor, opts: { limit?: number } = {}) {
  assertCan(actor, "communications.send");
  const inflight = await db.select({ id: emailCampaigns.id }).from(emailCampaigns).where(eq(emailCampaigns.status, "sending"));
  for (const c of inflight) await refreshCampaignStatus(db, c.id);
  return db
    .select({
      id: emailCampaigns.id,
      subject: emailCampaigns.subject,
      audience: emailCampaigns.audience,
      audienceYear: emailCampaigns.audienceYear,
      status: emailCampaigns.status,
      scheduledAt: emailCampaigns.scheduledAt,
      recipientCount: emailCampaigns.recipientCount,
      sentCount: emailCampaigns.sentCount,
      failedCount: emailCampaigns.failedCount,
      startedAt: emailCampaigns.startedAt,
      finishedAt: emailCampaigns.finishedAt,
      createdAt: emailCampaigns.createdAt,
      updatedAt: emailCampaigns.updatedAt,
      createdByName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
    })
    .from(emailCampaigns)
    .innerJoin(users, eq(users.id, emailCampaigns.createdBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, emailCampaigns.createdBy))
    .orderBy(desc(emailCampaigns.updatedAt))
    .limit(Math.min(opts.limit ?? 100, 500));
}

export async function getCampaign(db: Executor, actor: Actor, campaignId: string) {
  assertCan(actor, "communications.send");
  if (!/^[0-9a-f-]{36}$/i.test(campaignId)) throw notFound("Campaign");
  await refreshCampaignStatus(db, campaignId);
  const [c] = await db
    .select({ c: emailCampaigns, createdByName: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})` })
    .from(emailCampaigns)
    .innerJoin(users, eq(users.id, emailCampaigns.createdBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, emailCampaigns.createdBy))
    .where(eq(emailCampaigns.id, campaignId));
  if (!c) throw notFound("Campaign");
  const recipients = await db
    .select({
      userId: emailCampaignRecipients.userId,
      email: emailCampaignRecipients.email,
      name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`,
      status: emailDeliveryLogs.status,
      attempts: emailDeliveryLogs.attempts,
      lastError: emailDeliveryLogs.lastError,
      sentAt: emailDeliveryLogs.sentAt,
    })
    .from(emailCampaignRecipients)
    .innerJoin(users, eq(users.id, emailCampaignRecipients.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, emailCampaignRecipients.userId))
    .leftJoin(emailDeliveryLogs, eq(emailDeliveryLogs.id, emailCampaignRecipients.deliveryLogId))
    .where(eq(emailCampaignRecipients.campaignId, campaignId))
    .orderBy(sql`${emailDeliveryLogs.status} = 'sent'`, sql`coalesce(${userProfiles.displayName}, ${users.name})`);
  return { ...c.c, createdByName: c.createdByName, recipients };
}

/** Human description of who a campaign targets. */
export function describeAudience(c: { audience: string; audienceYear: number | null }, bandNames: string[] = []): string {
  switch (c.audience) {
    case "all_active":
      return "All active members";
    case "all_registered":
      return "All registered members";
    case "academic_year":
      return c.audienceYear ? `Batch K${String(c.audienceYear).slice(-2)}` : "Batch";
    case "band_leaders":
      return "Band leaders";
    case "bands":
      return bandNames.length ? `Bands: ${bandNames.join(", ")}` : "Specific bands";
    case "core_team":
      return "Core team";
    case "selected":
      return "Selected members";
    default:
      return c.audience;
  }
}

export const scheduledLabel = (d: Date) => formatDateTime(d);
