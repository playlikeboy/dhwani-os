import { and, asc, desc, eq, gt, inArray, lt, lte, ne, or, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import {
  bandMembers,
  bands,
  clubMemberships,
  meetingParticipants,
  meetingReminders,
  meetingRsvps,
  meetings,
  userProfiles,
  users,
} from "@/db/schema";
import { formatDayLong, formatRange, formatTime, fromLocal, parseHm } from "@/lib/time";
import {
  MEETING_TYPE_LABELS,
  cancelMeetingSchema,
  createMeetingSchema,
  meetingRsvpSchema,
  rescheduleMeetingSchema,
  updateMeetingSchema,
  type MeetingAudience,
  type MeetingType,
} from "@/lib/validation/meeting";
import { type Actor, assertActiveMember, assertCan, can } from "../actor";
import { audit } from "../audit";
import { conflict, forbidden, invalid, notFound } from "../errors";
import { notify } from "../notify";
import { getSettings } from "../settings";

/* ───────────────────────────── Types ───────────────────────────── */

export type MeetingRow = typeof meetings.$inferSelect;
export type RsvpStatus = "going" | "not_going" | "maybe";

export type MeetingSummary = {
  id: string;
  title: string;
  type: MeetingType;
  status: MeetingRow["status"];
  location: string;
  startsAt: Date;
  endsAt: Date;
  audience: MeetingAudience;
  version: number;
  cancelReason: string | null;
  myRsvp: RsvpStatus | null;
  required: boolean;
  isParticipant: boolean;
  counts: { going: number; maybe: number; notGoing: number; invited: number };
};

export type MeetingDetail = MeetingSummary & {
  description: string | null;
  agenda: string | null;
  attachmentUrl: string | null;
  bandId: string | null;
  bandName: string | null;
  createdByName: string;
  publishedAt: Date | null;
  cancelledAt: Date | null;
  updatedAt: Date;
  mandatory: boolean;
  canManage: boolean;
  canRsvp: boolean;
  isOver: boolean;
  /** Admins only. */
  participants: Array<{ userId: string; name: string; image: string | null; required: boolean; rsvp: RsvpStatus | null }> | null;
  reminders: Array<{ id: string; offsetMinutes: number; sendAt: Date; status: "pending" | "sent" | "cancelled"; meetingVersion: number }> | null;
};

const CORE_ROLES = ["moderator", "admin", "super_admin"] as const;
const MAX_MINUTES = 12 * 60;

/* ───────────────────────────── Helpers ───────────────────────────── */

/** IST date + HH:MM → instants. An end time at or before the start means the next day. */
export function resolveWhen(date: string, startTime: string, endTime: string) {
  const s = parseHm(startTime);
  let e = parseHm(endTime);
  if (e <= s) e += 1440;
  if (e - s > MAX_MINUTES) throw invalid("Meetings can be at most 12 hours long.", { endTime: "Too long" });
  return { startsAt: fromLocal(date, s), endsAt: fromLocal(date, e) };
}

async function resolveAudience(
  db: Executor,
  audience: MeetingAudience,
  bandId: string | null | undefined,
  selected: string[],
): Promise<string[]> {
  if (audience === "all_active") {
    const rows = await db.select({ id: clubMemberships.userId }).from(clubMemberships).where(eq(clubMemberships.status, "active"));
    return rows.map((r) => r.id);
  }
  if (audience === "core_team") {
    const rows = await db
      .select({ id: clubMemberships.userId })
      .from(clubMemberships)
      .where(and(eq(clubMemberships.status, "active"), inArray(clubMemberships.role, [...CORE_ROLES])));
    return rows.map((r) => r.id);
  }
  if (audience === "band") {
    if (!bandId) throw invalid("Choose a band.", { bandId: "Required" });
    const [band] = await db.select({ id: bands.id }).from(bands).where(eq(bands.id, bandId));
    if (!band) throw notFound("Band");
    const rows = await db
      .select({ id: bandMembers.userId })
      .from(bandMembers)
      .innerJoin(clubMemberships, eq(clubMemberships.userId, bandMembers.userId))
      .where(and(eq(bandMembers.bandId, bandId), sql`${bandMembers.leftAt} IS NULL`, eq(clubMemberships.status, "active")));
    return rows.map((r) => r.id);
  }
  const unique = [...new Set(selected)];
  if (unique.length === 0) throw invalid("Pick at least one participant.", { participantIds: "Required" });
  const rows = await db
    .select({ id: clubMemberships.userId })
    .from(clubMemberships)
    .where(and(inArray(clubMemberships.userId, unique), eq(clubMemberships.status, "active")));
  return rows.map((r) => r.id);
}

/** Make participant rows match the audience. Never removes people who already RSVP'd. */
async function syncParticipants(tx: Executor, meetingId: string, userIds: string[], required: boolean) {
  const existing = await tx
    .select({ userId: meetingParticipants.userId })
    .from(meetingParticipants)
    .where(eq(meetingParticipants.meetingId, meetingId));
  const want = new Set(userIds);
  const have = new Set(existing.map((e) => e.userId));
  const toAdd = userIds.filter((id) => !have.has(id));
  const toRemove = [...have].filter((id) => !want.has(id));
  if (toAdd.length) {
    await tx
      .insert(meetingParticipants)
      .values(toAdd.map((userId) => ({ meetingId, userId, required })))
      .onConflictDoNothing();
  }
  if (toRemove.length) {
    const rsvped = await tx
      .select({ userId: meetingRsvps.userId })
      .from(meetingRsvps)
      .where(and(eq(meetingRsvps.meetingId, meetingId), inArray(meetingRsvps.userId, toRemove)));
    const keep = new Set(rsvped.map((r) => r.userId));
    const drop = toRemove.filter((id) => !keep.has(id));
    if (drop.length) {
      await tx
        .delete(meetingParticipants)
        .where(and(eq(meetingParticipants.meetingId, meetingId), inArray(meetingParticipants.userId, drop)));
    }
  }
  await tx.update(meetingParticipants).set({ required }).where(eq(meetingParticipants.meetingId, meetingId));
}

async function participantIds(tx: Executor, meetingId: string, opts: { excludeNotGoing?: boolean } = {}) {
  const rows = await tx
    .select({ userId: meetingParticipants.userId, rsvp: meetingRsvps.status })
    .from(meetingParticipants)
    .leftJoin(
      meetingRsvps,
      and(eq(meetingRsvps.meetingId, meetingParticipants.meetingId), eq(meetingRsvps.userId, meetingParticipants.userId)),
    )
    .where(eq(meetingParticipants.meetingId, meetingId));
  return rows.filter((r) => !(opts.excludeNotGoing && r.rsvp === "not_going")).map((r) => r.userId);
}

async function isMandatory(tx: Executor, meetingId: string) {
  const [r] = await tx
    .select({ id: meetingParticipants.userId })
    .from(meetingParticipants)
    .where(and(eq(meetingParticipants.meetingId, meetingId), eq(meetingParticipants.required, true)))
    .limit(1);
  return Boolean(r);
}

async function createReminders(tx: Executor, m: Pick<MeetingRow, "id" | "startsAt" | "version">, now = new Date()) {
  const settings = await getSettings(tx);
  const offsets = [...new Set([settings.meetings.firstReminderMinutes, settings.meetings.secondReminderMinutes])].filter((o) => o > 0);
  const rows = offsets
    .map((offsetMinutes) => ({
      meetingId: m.id,
      offsetMinutes,
      meetingVersion: m.version,
      sendAt: new Date(m.startsAt.getTime() - offsetMinutes * 60_000),
    }))
    .filter((r) => r.sendAt.getTime() > now.getTime());
  if (rows.length) await tx.insert(meetingReminders).values(rows).onConflictDoNothing();
}

async function cancelPendingReminders(tx: Executor, meetingId: string) {
  await tx
    .update(meetingReminders)
    .set({ status: "cancelled" })
    .where(and(eq(meetingReminders.meetingId, meetingId), eq(meetingReminders.status, "pending")));
}

function details(m: Pick<MeetingRow, "startsAt" | "endsAt" | "location" | "type">) {
  return [
    { label: "When", value: `${formatDayLong(m.startsAt)}, ${formatTime(m.startsAt)} – ${formatTime(m.endsAt)} IST` },
    { label: "Where", value: m.location },
    { label: "Type", value: MEETING_TYPE_LABELS[m.type] },
  ];
}

async function lockMeeting(tx: Executor, id: string) {
  const [m] = await tx.select().from(meetings).where(eq(meetings.id, id)).for("update");
  if (!m) throw notFound("Meeting");
  return m;
}

/* ─────────────────────────── Admin actions ─────────────────────────── */

export async function createMeeting(db: Executor, actor: Actor, raw: unknown, now = new Date()) {
  assertCan(actor, "meetings.manage");
  const input = createMeetingSchema.parse(raw);
  const { startsAt, endsAt } = resolveWhen(input.date, input.startTime, input.endTime);
  if (startsAt.getTime() < now.getTime() - 60_000) throw invalid("That time has already passed.", { date: "In the past" });
  const result = await db.transaction(async (tx) => {
    const ids = await resolveAudience(tx, input.audience, input.bandId, input.participantIds);
    const [m] = await tx
      .insert(meetings)
      .values({
        title: input.title,
        description: input.description,
        type: input.type,
        location: input.location,
        agenda: input.agenda,
        attachmentUrl: input.attachmentUrl,
        startsAt,
        endsAt,
        audience: input.audience,
        bandId: input.audience === "band" ? (input.bandId ?? null) : null,
        createdBy: actor.userId,
      })
      .returning();
    await syncParticipants(tx, m!.id, ids, input.mandatory);
    await audit(tx, {
      actorId: actor.userId,
      action: "meeting.created",
      entityType: "meeting",
      entityId: m!.id,
      metadata: { title: m!.title, startsAt: startsAt.toISOString(), audience: input.audience, invited: ids.length },
    });
    return m!;
  });
  if (input.publish) await publishMeeting(db, actor, result.id, now);
  return { id: result.id };
}

export async function publishMeeting(db: Executor, actor: Actor, meetingId: string, now = new Date()) {
  assertCan(actor, "meetings.manage");
  return db.transaction(async (tx) => {
    const m = await lockMeeting(tx, meetingId);
    if (m.status !== "draft") throw conflict("Only drafts can be published.");
    if (m.startsAt.getTime() < now.getTime()) throw invalid("This meeting's time has passed — reschedule it first.");
    const mandatory = await isMandatory(tx, m.id);
    // Re-resolve group audiences: membership may have changed since the draft.
    if (m.audience !== "selected") {
      const ids = await resolveAudience(tx, m.audience as MeetingAudience, m.bandId, []);
      await syncParticipants(tx, m.id, ids, mandatory);
    }
    const ids = await participantIds(tx, m.id);
    if (ids.length === 0) throw invalid("Nobody would be invited — check the audience.");
    await tx.update(meetings).set({ status: "scheduled", publishedAt: now, updatedAt: now }).where(eq(meetings.id, m.id));
    await createReminders(tx, m, now);
    await notify(tx, {
      userIds: ids,
      category: "meeting",
      critical: mandatory || m.type === "announcement",
      title: `${mandatory ? "Mandatory: " : ""}${m.title}`,
      body: `${formatRange(m.startsAt, m.endsAt)} · ${m.location}`,
      href: `/meetings/${m.id}`,
      dedupeKey: `meeting-invite:${m.id}`,
      exceptUserId: actor.userId,
      email: {
        subject: `${mandatory ? "[Mandatory] " : ""}Meeting: ${m.title} — ${formatDayLong(m.startsAt)}`,
        eyebrow: mandatory ? "Mandatory meeting" : "Meeting invitation",
        title: m.title,
        body: [m.description ?? "", m.agenda ? `## Agenda\n${m.agenda}` : "", "Let us know if you can make it — RSVP in the app."]
          .filter(Boolean)
          .join("\n\n"),
        details: details(m),
        cta: { label: "View & RSVP", href: `/meetings/${m.id}` },
        tone: mandatory || m.type === "announcement" ? "important" : "normal",
        footerNote: "You're receiving this because you were invited to a Dhwani meeting.",
      },
    });
    await audit(tx, { actorId: actor.userId, action: "meeting.published", entityType: "meeting", entityId: m.id, metadata: { invited: ids.length } });
    return { invited: ids.length };
  });
}

export async function updateMeeting(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "meetings.manage");
  const input = updateMeetingSchema.parse(raw);
  return db.transaction(async (tx) => {
    const m = await lockMeeting(tx, input.meetingId);
    if (m.status === "cancelled" || m.status === "completed") throw conflict(`This meeting is ${m.status}.`);
    const now = new Date();
    await tx
      .update(meetings)
      .set({
        title: input.title,
        description: input.description,
        type: input.type,
        location: input.location,
        agenda: input.agenda,
        attachmentUrl: input.attachmentUrl,
        updatedAt: now,
      })
      .where(eq(meetings.id, m.id));
    const mandatory = input.mandatory ?? (await isMandatory(tx, m.id));
    if (m.status === "draft" && input.audience) {
      const ids = await resolveAudience(tx, input.audience, input.bandId, input.participantIds ?? []);
      await tx
        .update(meetings)
        .set({ audience: input.audience, bandId: input.audience === "band" ? (input.bandId ?? null) : null })
        .where(eq(meetings.id, m.id));
      await syncParticipants(tx, m.id, ids, mandatory);
    } else if (input.mandatory !== undefined) {
      await tx.update(meetingParticipants).set({ required: mandatory }).where(eq(meetingParticipants.meetingId, m.id));
    }
    const changed: string[] = [];
    if (m.title !== input.title) changed.push("title");
    if (m.location !== input.location) changed.push("location");
    if ((m.agenda ?? null) !== input.agenda) changed.push("agenda");
    if ((m.attachmentUrl ?? null) !== input.attachmentUrl) changed.push("document");
    // Only tell people about changes that matter to them.
    const meaningful = changed.filter((c) => c !== "title" || changed.length === 1);
    if (m.status === "scheduled" && meaningful.length > 0) {
      const ids = await participantIds(tx, m.id, { excludeNotGoing: true });
      const what = meaningful.includes("location") ? `New location: ${input.location}` : `Updated ${meaningful.join(", ")}`;
      await notify(tx, {
        userIds: ids,
        category: "meeting",
        title: `Meeting updated: ${input.title}`,
        body: what,
        href: `/meetings/${m.id}`,
        dedupeKey: `meeting-update:${m.id}:${now.getTime()}`,
        exceptUserId: actor.userId,
        email: meaningful.includes("location")
          ? {
              eyebrow: "Meeting updated",
              title: input.title,
              body: `The location changed to **${input.location}**.`,
              details: details({ ...m, location: input.location, type: input.type }),
              cta: { label: "Open meeting", href: `/meetings/${m.id}` },
            }
          : undefined,
      });
    }
    await audit(tx, { actorId: actor.userId, action: "meeting.updated", entityType: "meeting", entityId: m.id, metadata: { changed } });
    return { changed };
  });
}

export async function rescheduleMeeting(db: Executor, actor: Actor, raw: unknown, now = new Date()) {
  assertCan(actor, "meetings.manage");
  const input = rescheduleMeetingSchema.parse(raw);
  const { startsAt, endsAt } = resolveWhen(input.date, input.startTime, input.endTime);
  if (startsAt.getTime() < now.getTime() - 60_000) throw invalid("Pick a time in the future.", { date: "In the past" });
  return db.transaction(async (tx) => {
    const m = await lockMeeting(tx, input.meetingId);
    if (m.status === "cancelled" || m.status === "completed") throw conflict(`This meeting is ${m.status}.`);
    if (m.startsAt.getTime() === startsAt.getTime() && m.endsAt.getTime() === endsAt.getTime()) {
      throw conflict("That's the same time as before.");
    }
    const version = m.version + 1;
    await tx.update(meetings).set({ startsAt, endsAt, version, updatedAt: now }).where(eq(meetings.id, m.id));
    await cancelPendingReminders(tx, m.id);
    if (m.status === "scheduled") {
      await createReminders(tx, { id: m.id, startsAt, version }, now);
      const ids = await participantIds(tx, m.id);
      const mandatory = await isMandatory(tx, m.id);
      const oldWhen = formatRange(m.startsAt, m.endsAt);
      const newWhen = formatRange(startsAt, endsAt);
      await notify(tx, {
        userIds: ids,
        category: "meeting",
        critical: mandatory,
        title: `Rescheduled: ${m.title}`,
        body: `${oldWhen} → ${newWhen}`,
        href: `/meetings/${m.id}`,
        dedupeKey: `meeting-reschedule:${m.id}:v${version}`,
        exceptUserId: actor.userId,
        email: {
          subject: `Rescheduled: ${m.title} — now ${formatDayLong(startsAt)}`,
          eyebrow: "Meeting rescheduled",
          title: m.title,
          body: `This meeting has moved.\n\n> Was: ${oldWhen}\n\n**Now: ${newWhen}**${input.note ? `\n\n${input.note}` : ""}\n\nIf your plans changed, update your RSVP.`,
          details: details({ ...m, startsAt, endsAt }),
          cta: { label: "Update RSVP", href: `/meetings/${m.id}` },
          tone: "important",
        },
      });
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "meeting.rescheduled",
      entityType: "meeting",
      entityId: m.id,
      metadata: { from: m.startsAt.toISOString(), to: startsAt.toISOString(), version, note: input.note },
    });
    return { version };
  });
}

export async function cancelMeeting(db: Executor, actor: Actor, raw: unknown) {
  assertCan(actor, "meetings.manage");
  const input = cancelMeetingSchema.parse(raw);
  return db.transaction(async (tx) => {
    const m = await lockMeeting(tx, input.meetingId);
    if (m.status === "cancelled") throw conflict("Already cancelled.");
    if (m.status === "completed") throw conflict("This meeting already happened.");
    const now = new Date();
    await tx
      .update(meetings)
      .set({ status: "cancelled", cancelledAt: now, cancelReason: input.reason, updatedAt: now })
      .where(eq(meetings.id, m.id));
    await cancelPendingReminders(tx, m.id);
    if (m.status === "scheduled") {
      const ids = await participantIds(tx, m.id);
      await notify(tx, {
        userIds: ids,
        category: "meeting",
        critical: await isMandatory(tx, m.id),
        title: `Cancelled: ${m.title}`,
        body: input.reason,
        href: `/meetings/${m.id}`,
        dedupeKey: `meeting-cancel:${m.id}`,
        exceptUserId: actor.userId,
        email: {
          subject: `Cancelled: ${m.title} (${formatDayLong(m.startsAt)})`,
          eyebrow: "Meeting cancelled",
          title: m.title,
          body: `This meeting has been cancelled.\n\n> ${input.reason}`,
          details: details(m),
          tone: "important",
        },
      });
    }
    await audit(tx, { actorId: actor.userId, action: "meeting.cancelled", entityType: "meeting", entityId: m.id, metadata: { reason: input.reason } });
    return { ok: true };
  });
}

export async function completeMeeting(db: Executor, actor: Actor, meetingId: string, now = new Date()) {
  assertCan(actor, "meetings.manage");
  return db.transaction(async (tx) => {
    const m = await lockMeeting(tx, meetingId);
    if (m.status !== "scheduled") throw conflict("Only scheduled meetings can be marked completed.");
    if (m.startsAt.getTime() > now.getTime()) throw conflict("This meeting hasn't started yet.");
    await tx.update(meetings).set({ status: "completed", updatedAt: now }).where(eq(meetings.id, m.id));
    await cancelPendingReminders(tx, m.id);
    await audit(tx, { actorId: actor.userId, action: "meeting.completed", entityType: "meeting", entityId: m.id });
    return { ok: true };
  });
}

/* ─────────────────────────── Member actions ─────────────────────────── */

export async function rsvpMeeting(db: Executor, actor: Actor, raw: unknown, now = new Date()) {
  assertActiveMember(actor);
  const input = meetingRsvpSchema.parse(raw);
  return db.transaction(async (tx) => {
    const [m] = await tx.select().from(meetings).where(eq(meetings.id, input.meetingId));
    if (!m || m.status === "draft") throw notFound("Meeting");
    if (m.status === "cancelled") throw conflict("This meeting was cancelled.");
    if (m.status === "completed" || m.endsAt.getTime() <= now.getTime()) throw conflict("This meeting is over.");
    const [p] = await tx
      .select({ userId: meetingParticipants.userId })
      .from(meetingParticipants)
      .where(and(eq(meetingParticipants.meetingId, m.id), eq(meetingParticipants.userId, actor.userId)));
    if (!p) {
      if (m.audience !== "all_active") throw forbidden("This meeting is for invited members only.");
      await tx.insert(meetingParticipants).values({ meetingId: m.id, userId: actor.userId, required: false }).onConflictDoNothing();
    }
    await tx
      .insert(meetingRsvps)
      .values({ meetingId: m.id, userId: actor.userId, status: input.status })
      .onConflictDoUpdate({ target: [meetingRsvps.meetingId, meetingRsvps.userId], set: { status: input.status, updatedAt: now } });
    return { status: input.status };
  });
}

/* ─────────────────────────── Reminders (cron) ─────────────────────────── */

/**
 * Send due meeting reminders. Reminders created for an older version of a meeting
 * (it was rescheduled) or for a meeting no longer scheduled are cancelled, never sent.
 * Rows are claimed with SKIP LOCKED and notifications carry a per-reminder dedupe key,
 * so overlapping or repeated runs can't double-send.
 */
export async function runMeetingReminders(db: Executor, now = new Date()) {
  const stale = await db.execute(sql`
    UPDATE meeting_reminders r SET status = 'cancelled'
    FROM meetings m
    WHERE m.id = r.meeting_id AND r.status = 'pending'
      AND (m.version <> r.meeting_version OR m.status <> 'scheduled')
  `);
  let sent = 0;
  let skipped = 0;
  await db.transaction(async (tx) => {
    const due = await tx
      .select({ r: meetingReminders, m: meetings })
      .from(meetingReminders)
      .innerJoin(meetings, eq(meetings.id, meetingReminders.meetingId))
      .where(
        and(
          eq(meetingReminders.status, "pending"),
          lte(meetingReminders.sendAt, now),
          eq(meetings.status, "scheduled"),
          eq(meetings.version, meetingReminders.meetingVersion),
        ),
      )
      .orderBy(asc(meetingReminders.sendAt))
      .limit(100)
      .for("update", { of: meetingReminders, skipLocked: true });
    for (const { r, m } of due) {
      if (m.startsAt.getTime() <= now.getTime()) {
        // Too late to be useful (scheduler was down) — don't remind about the past.
        await tx.update(meetingReminders).set({ status: "cancelled" }).where(eq(meetingReminders.id, r.id));
        skipped++;
        continue;
      }
      const ids = await participantIds(tx, m.id, { excludeNotGoing: true });
      const mandatory = await isMandatory(tx, m.id);
      const lead = r.offsetMinutes >= 1440 ? "tomorrow" : r.offsetMinutes >= 120 ? `in ${Math.round(r.offsetMinutes / 60)} hours` : `in ${r.offsetMinutes} minutes`;
      await notify(tx, {
        userIds: ids,
        category: "reminder",
        critical: mandatory,
        title: `${m.title} — ${lead}`,
        body: `${formatTime(m.startsAt)} · ${m.location}`,
        href: `/meetings/${m.id}`,
        dedupeKey: `meeting-reminder:${r.id}`,
        email: {
          subject: `Reminder: ${m.title} ${lead} (${formatTime(m.startsAt)})`,
          eyebrow: "Meeting reminder",
          title: m.title,
          body: m.agenda ? `## Agenda\n${m.agenda}` : "See you there.",
          details: details(m),
          cta: { label: "Open meeting", href: `/meetings/${m.id}` },
        },
      });
      await tx.update(meetingReminders).set({ status: "sent", sentAt: now }).where(eq(meetingReminders.id, r.id));
      sent++;
    }
  });
  return { sent, skipped, cancelledStale: stale.rowCount ?? 0 };
}

/* ───────────────────────────── Reads ───────────────────────────── */

async function countsFor(db: Executor, ids: string[]) {
  const map = new Map<string, MeetingSummary["counts"]>();
  if (ids.length === 0) return map;
  const invited = await db
    .select({ id: meetingParticipants.meetingId, n: sql<number>`count(*)::int` })
    .from(meetingParticipants)
    .where(inArray(meetingParticipants.meetingId, ids))
    .groupBy(meetingParticipants.meetingId);
  const rsvps = await db
    .select({ id: meetingRsvps.meetingId, status: meetingRsvps.status, n: sql<number>`count(*)::int` })
    .from(meetingRsvps)
    .where(inArray(meetingRsvps.meetingId, ids))
    .groupBy(meetingRsvps.meetingId, meetingRsvps.status);
  for (const id of ids) map.set(id, { going: 0, maybe: 0, notGoing: 0, invited: 0 });
  for (const r of invited) map.get(r.id)!.invited = r.n;
  for (const r of rsvps) {
    const c = map.get(r.id)!;
    if (r.status === "going") c.going = r.n;
    else if (r.status === "maybe") c.maybe = r.n;
    else c.notGoing = r.n;
  }
  return map;
}

function toSummary(
  m: MeetingRow,
  extra: { myRsvp: RsvpStatus | null; required: boolean; isParticipant: boolean; counts: MeetingSummary["counts"] },
): MeetingSummary {
  return {
    id: m.id,
    title: m.title,
    type: m.type,
    status: m.status,
    location: m.location,
    startsAt: m.startsAt,
    endsAt: m.endsAt,
    audience: m.audience as MeetingAudience,
    version: m.version,
    cancelReason: m.cancelReason,
    ...extra,
  };
}

/** Meetings visible to a member: published and either invited or open to all active members. */
function visibleTo(userId: string) {
  return and(
    ne(meetings.status, "draft"),
    or(
      eq(meetings.audience, "all_active"),
      sql`EXISTS (SELECT 1 FROM meeting_participants mp WHERE mp.meeting_id = ${meetings.id} AND mp.user_id = ${userId})`,
    ),
  );
}

export async function listMeetingsForUser(
  db: Executor,
  actor: Actor,
  opts: { scope: "upcoming" | "past"; limit?: number; now?: Date } = { scope: "upcoming" },
): Promise<MeetingSummary[]> {
  const now = opts.now ?? new Date();
  const rows = await db
    .select({ m: meetings, rsvp: meetingRsvps.status, required: meetingParticipants.required, pid: meetingParticipants.userId })
    .from(meetings)
    .leftJoin(meetingRsvps, and(eq(meetingRsvps.meetingId, meetings.id), eq(meetingRsvps.userId, actor.userId)))
    .leftJoin(
      meetingParticipants,
      and(eq(meetingParticipants.meetingId, meetings.id), eq(meetingParticipants.userId, actor.userId)),
    )
    .where(
      and(
        visibleTo(actor.userId),
        opts.scope === "upcoming"
          ? and(gt(meetings.endsAt, now), ne(meetings.status, "completed"))
          : or(lte(meetings.endsAt, now), eq(meetings.status, "completed")),
      ),
    )
    .orderBy(opts.scope === "upcoming" ? asc(meetings.startsAt) : desc(meetings.startsAt))
    .limit(opts.limit ?? 50);
  const counts = await countsFor(db, rows.map((r) => r.m.id));
  return rows.map((r) =>
    toSummary(r.m, {
      myRsvp: r.rsvp ?? null,
      required: r.required ?? false,
      isParticipant: Boolean(r.pid),
      counts: counts.get(r.m.id)!,
    }),
  );
}

/** Meetings overlapping [from, to) for the club calendar layer (no drafts, no cancelled). */
export async function listMeetingsInRange(db: Executor, actor: Actor, from: Date, to: Date) {
  const rows = await db
    .select({ id: meetings.id, title: meetings.title, type: meetings.type, location: meetings.location, startsAt: meetings.startsAt, endsAt: meetings.endsAt })
    .from(meetings)
    .where(
      and(
        visibleTo(actor.userId),
        ne(meetings.status, "cancelled"),
        lt(meetings.startsAt, to),
        gt(meetings.endsAt, from),
      ),
    )
    .orderBy(asc(meetings.startsAt));
  return rows;
}

export async function listMeetingsAdmin(db: Executor, actor: Actor, opts: { scope?: "upcoming" | "past" | "drafts" | "all"; now?: Date } = {}) {
  assertCan(actor, "meetings.manage");
  const now = opts.now ?? new Date();
  const scope = opts.scope ?? "all";
  const rows = await db
    .select()
    .from(meetings)
    .where(
      scope === "drafts"
        ? eq(meetings.status, "draft")
        : scope === "upcoming"
          ? and(eq(meetings.status, "scheduled"), gt(meetings.endsAt, now))
          : scope === "past"
            ? or(lte(meetings.endsAt, now), inArray(meetings.status, ["completed", "cancelled"]))
            : undefined,
    )
    .orderBy(scope === "past" ? desc(meetings.startsAt) : asc(meetings.startsAt))
    .limit(200);
  const counts = await countsFor(db, rows.map((r) => r.id));
  return rows.map((m) => toSummary(m, { myRsvp: null, required: false, isParticipant: false, counts: counts.get(m.id)! }));
}

export async function getMeeting(db: Executor, actor: Actor, id: string, now = new Date()): Promise<MeetingDetail> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("Meeting");
  const manage = can(actor, "meetings.manage");
  if (!manage) assertActiveMember(actor);
  const [m] = await db.select().from(meetings).where(eq(meetings.id, id));
  if (!m) throw notFound("Meeting");
  const [mine] = await db
    .select({ required: meetingParticipants.required })
    .from(meetingParticipants)
    .where(and(eq(meetingParticipants.meetingId, id), eq(meetingParticipants.userId, actor.userId)));
  if (!manage && (m.status === "draft" || (!mine && m.audience !== "all_active"))) throw notFound("Meeting");
  const [myRsvp] = await db
    .select({ status: meetingRsvps.status })
    .from(meetingRsvps)
    .where(and(eq(meetingRsvps.meetingId, id), eq(meetingRsvps.userId, actor.userId)));
  const counts = (await countsFor(db, [id])).get(id)!;
  const [creator] = await db
    .select({ name: users.name, displayName: userProfiles.displayName })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, m.createdBy));
  const [band] = m.bandId ? await db.select({ name: bands.name }).from(bands).where(eq(bands.id, m.bandId)) : [];
  const mandatory = await isMandatory(db, id);
  let participants: MeetingDetail["participants"] = null;
  let reminders: MeetingDetail["reminders"] = null;
  if (manage) {
    const rows = await db
      .select({
        userId: meetingParticipants.userId,
        required: meetingParticipants.required,
        name: users.name,
        displayName: userProfiles.displayName,
        image: users.image,
        rsvp: meetingRsvps.status,
      })
      .from(meetingParticipants)
      .innerJoin(users, eq(users.id, meetingParticipants.userId))
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(
        meetingRsvps,
        and(eq(meetingRsvps.meetingId, meetingParticipants.meetingId), eq(meetingRsvps.userId, meetingParticipants.userId)),
      )
      .where(eq(meetingParticipants.meetingId, id));
    const order = { going: 0, maybe: 1, not_going: 3 } as const;
    participants = rows
      .map((r) => ({ userId: r.userId, name: r.displayName || r.name, image: r.image, required: r.required, rsvp: r.rsvp ?? null }))
      .sort((a, b) => (a.rsvp ? order[a.rsvp] : 2) - (b.rsvp ? order[b.rsvp] : 2) || a.name.localeCompare(b.name));
    reminders = await db
      .select({
        id: meetingReminders.id,
        offsetMinutes: meetingReminders.offsetMinutes,
        sendAt: meetingReminders.sendAt,
        status: meetingReminders.status,
        meetingVersion: meetingReminders.meetingVersion,
      })
      .from(meetingReminders)
      .where(eq(meetingReminders.meetingId, id))
      .orderBy(desc(meetingReminders.meetingVersion), asc(meetingReminders.sendAt));
  }
  const isOver = m.status === "completed" || m.endsAt.getTime() <= now.getTime();
  return {
    ...toSummary(m, { myRsvp: myRsvp?.status ?? null, required: mine?.required ?? false, isParticipant: Boolean(mine), counts }),
    description: m.description,
    agenda: m.agenda,
    attachmentUrl: m.attachmentUrl,
    bandId: m.bandId,
    bandName: band?.name ?? null,
    createdByName: creator ? creator.displayName || creator.name : "Admin",
    publishedAt: m.publishedAt,
    cancelledAt: m.cancelledAt,
    updatedAt: m.updatedAt,
    mandatory,
    canManage: manage,
    canRsvp: m.status === "scheduled" && !isOver && actor.state === "active" && (Boolean(mine) || m.audience === "all_active"),
    isOver,
    participants,
    reminders,
  };
}

/** For admin forms: approved bands to target. */
export async function listBandsForMeetings(db: Executor, actor: Actor) {
  assertCan(actor, "meetings.manage");
  return db.select({ id: bands.id, name: bands.name }).from(bands).where(eq(bands.status, "approved")).orderBy(asc(bands.name));
}

/** Selected participants for the edit form (drafts). */
export async function meetingParticipantPicks(db: Executor, actor: Actor, meetingId: string) {
  assertCan(actor, "meetings.manage");
  return db
    .select({ userId: users.id, name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})` })
    .from(meetingParticipants)
    .innerJoin(users, eq(users.id, meetingParticipants.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(meetingParticipants.meetingId, meetingId));
}


const CAL_ACCENT: Record<MeetingType, string> = {
  general: "#7a9a1a",
  core_team: "#7c6cf0",
  band: "#e5542f",
  event_planning: "#c8921a",
  auditions: "#2a9d95",
  announcement: "#e23d5c",
};

/** Meetings shaped for the club calendar's events layer (CalEvent-compatible). */
export async function meetingsAsCalendarEvents(db: Executor, actor: Actor, range: { from: Date; to: Date }) {
  const rows = await listMeetingsInRange(db, actor, range.from, range.to);
  return rows.map((m) => ({
    id: `meeting-${m.id}`,
    slug: m.id,
    title: m.title,
    type: m.type,
    venue: m.location,
    startsAt: m.startsAt,
    endsAt: m.endsAt,
    accentColor: CAL_ACCENT[m.type],
    kind: "meeting" as const,
    href: `/meetings/${m.id}`,
  }));
}
