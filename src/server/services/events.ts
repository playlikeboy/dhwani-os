/**
 * Events & performances: admin lifecycle (draft → published → completed / cancelled),
 * member RSVP with capacity enforced under a row lock, event teams (participants) and
 * verified attendance feeding the contribution graph.
 */
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import {
  bandActivities,
  bandMembers,
  bands,
  clubMemberships,
  eventParticipants,
  eventRegistrations,
  events,
  memberActivities,
  userProfiles,
  users,
} from "@/db/schema";
import { localDateOf } from "@/lib/time";
import {
  addParticipantSchema,
  createEventSchema,
  listEventsSchema,
  rsvpSchema,
  updateEventSchema,
} from "@/lib/validation/event";
import { assertActiveMember, assertCan, can, type Actor } from "../actor";
import { audit } from "../audit";
import { conflict, invalid, notFound, pgCode } from "../errors";
import { notify } from "../notify";
import { getSettings } from "../settings";
import { recordEventActivity } from "./activity";

type EventRow = typeof events.$inferSelect;
type ParticipantRow = typeof eventParticipants.$inferSelect;
type ActivityKind = "performance" | "event_participation";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_COUNTED_MINUTES = 240;

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the form.", fields);
}

function slugify(title: string): string {
  const s = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || "event";
}

async function uniqueSlug(tx: Executor, title: string): Promise<string> {
  const base = slugify(title);
  const taken = new Set(
    (await tx.select({ slug: events.slug }).from(events).where(sql`${events.slug} LIKE ${`${base}%`}`)).map(
      (r) => r.slug,
    ),
  );
  if (!taken.has(base)) return base;
  for (let i = 2; i < 500; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now().toString(36)}`;
}

const countedMinutes = (e: Pick<EventRow, "startsAt" | "endsAt">) =>
  Math.min(MAX_COUNTED_MINUTES, Math.max(0, Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000)));

const kindForRole = (role: ParticipantRow["role"]): ActivityKind =>
  role === "performer" ? "performance" : "event_participation";

async function lockEvent(tx: Executor, eventId: string): Promise<EventRow> {
  const [ev] = await tx.select().from(events).where(eq(events.id, eventId)).for("update");
  if (!ev) throw notFound("Event");
  return ev;
}

async function activeMemberIds(tx: Executor): Promise<string[]> {
  const rows = await tx
    .select({ userId: clubMemberships.userId })
    .from(clubMemberships)
    .where(eq(clubMemberships.status, "active"));
  return rows.map((r) => r.userId);
}

/* ─────────────────────────── Admin lifecycle ─────────────────────────── */

export async function createEvent(db: DB, actor: Actor, input: unknown): Promise<{ id: string; slug: string }> {
  assertCan(actor, "events.manage");
  const data = parse(createEventSchema, input);
  // Two admins creating the same title at once can race for a slug: retry on unique violation.
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const slug = await uniqueSlug(tx, data.title);
        const [row] = await tx
          .insert(events)
          .values({
            title: data.title,
            slug,
            type: data.type,
            description: data.description,
            venue: data.venue,
            startsAt: data.startsAt,
            endsAt: data.endsAt,
            capacity: data.capacity ?? null,
            registrationOpen: data.registrationOpen,
            ...(data.accentColor ? { accentColor: data.accentColor } : {}),
            createdBy: actor.userId,
          })
          .returning({ id: events.id, slug: events.slug });
        await audit(tx, {
          actorId: actor.userId,
          action: "event.create",
          entityType: "event",
          entityId: row!.id,
          metadata: { title: data.title, type: data.type },
        });
        return row!;
      });
    } catch (err) {
      if (pgCode(err) === "23505" && attempt < 3) continue;
      throw err;
    }
  }
}

export async function updateEvent(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "events.manage");
  const { eventId, ...patch } = parse(updateEventSchema, input);
  await db.transaction(async (tx) => {
    const ev = await lockEvent(tx, eventId);
    const startsAt = patch.startsAt ?? ev.startsAt;
    const endsAt = patch.endsAt ?? ev.endsAt;
    if (!(endsAt > startsAt)) throw invalid("The event must end after it starts", { endsAt: "Must be after the start" });
    if (patch.capacity != null) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(eventRegistrations)
        .where(and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "going")));
      if (patch.capacity < n) throw conflict(`${n} people are already going — capacity can't be lower than that.`);
    }
    const set: Partial<typeof events.$inferInsert> = {};
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.type !== undefined) set.type = patch.type;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.venue !== undefined) set.venue = patch.venue;
    if (patch.startsAt !== undefined) set.startsAt = patch.startsAt;
    if (patch.endsAt !== undefined) set.endsAt = patch.endsAt;
    if (patch.capacity !== undefined) set.capacity = patch.capacity ?? null;
    if (patch.registrationOpen !== undefined) set.registrationOpen = patch.registrationOpen;
    if (patch.accentColor !== undefined) set.accentColor = patch.accentColor;
    if (Object.keys(set).length === 0) return;
    await tx.update(events).set(set).where(eq(events.id, eventId));
    await audit(tx, {
      actorId: actor.userId,
      action: "event.update",
      entityType: "event",
      entityId: eventId,
      metadata: { fields: Object.keys(set) },
    });
  });
}

async function transition(
  db: DB,
  actor: Actor,
  eventId: string,
  to: EventRow["status"],
  allowedFrom: EventRow["status"][],
  after?: (tx: Executor, ev: EventRow) => Promise<void>,
  reason?: string,
): Promise<void> {
  assertCan(actor, "events.manage");
  await db.transaction(async (tx) => {
    const ev = await lockEvent(tx, eventId);
    if (ev.status === to) return; // idempotent
    if (!allowedFrom.includes(ev.status)) throw conflict(`A ${ev.status} event can't be moved to ${to}.`);
    await tx
      .update(events)
      .set({ status: to, ...(to === "published" ? { publishedAt: new Date() } : {}) })
      .where(eq(events.id, eventId));
    await audit(tx, {
      actorId: actor.userId,
      action: `event.${to === "draft" ? "unpublish" : to === "published" ? "publish" : to === "cancelled" ? "cancel" : "complete"}`,
      entityType: "event",
      entityId: eventId,
      metadata: { from: ev.status, to, ...(reason ? { reason } : {}) },
    });
    if (after) await after(tx, ev);
  });
}

/** Publish and tell every active member — exactly once per event, even if re-published later. */
export async function publishEvent(db: DB, actor: Actor, eventId: string): Promise<void> {
  await transition(db, actor, eventId, "published", ["draft"], async (tx, ev) => {
    await notify(tx, {
      userIds: await activeMemberIds(tx),
      category: "event",
      title: `New event: ${ev.title}`,
      body: `${ev.venue} · ${ev.startsAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`,
      href: `/events/${ev.slug}`,
      dedupeKey: `event-published:${ev.id}`,
      exceptUserId: actor.userId,
      email: {
        eyebrow: "New club event",
        details: [
          { label: "Where", value: ev.venue },
          {
            label: "When",
            value: ev.startsAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }),
          },
        ],
        cta: { label: "RSVP", href: `/events/${ev.slug}` },
      },
    });
  });
}

export async function unpublishEvent(db: DB, actor: Actor, eventId: string): Promise<void> {
  await transition(db, actor, eventId, "draft", ["published"]);
}

export async function cancelEvent(db: DB, actor: Actor, eventId: string, reason?: string): Promise<void> {
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  await transition(
    db,
    actor,
    eventId,
    "cancelled",
    ["draft", "published"],
    async (tx, ev) => {
      if (ev.status !== "published") return; // nobody saw a draft
      const regs = await tx
        .select({ userId: eventRegistrations.userId })
        .from(eventRegistrations)
        .where(and(eq(eventRegistrations.eventId, ev.id), ne(eventRegistrations.status, "cancelled")));
      const team = await tx
        .select({ userId: eventParticipants.userId })
        .from(eventParticipants)
        .where(and(eq(eventParticipants.eventId, ev.id), sql`${eventParticipants.userId} IS NOT NULL`));
      await notify(tx, {
        userIds: [...regs.map((r) => r.userId), ...team.map((t) => t.userId!)],
        category: "event",
        title: `Cancelled: ${ev.title}`,
        body: why || "This event has been cancelled.",
        href: `/events/${ev.slug}`,
        dedupeKey: `event-cancelled:${ev.id}`,
        exceptUserId: actor.userId,
        email: { eyebrow: "Event cancelled", tone: "important" },
      });
    },
    why || undefined,
  );
}

export async function completeEvent(db: DB, actor: Actor, eventId: string): Promise<void> {
  await transition(db, actor, eventId, "completed", ["published"]);
}

export async function setRegistrationOpen(db: DB, actor: Actor, eventId: string, open: boolean): Promise<void> {
  assertCan(actor, "events.manage");
  await db.transaction(async (tx) => {
    const ev = await lockEvent(tx, eventId);
    if (ev.registrationOpen === open) return;
    await tx.update(events).set({ registrationOpen: open }).where(eq(events.id, eventId));
    await audit(tx, {
      actorId: actor.userId,
      action: open ? "event.registration_open" : "event.registration_close",
      entityType: "event",
      entityId: eventId,
    });
  });
}

/* ───────────────────────────── Event teams ───────────────────────────── */

export async function addParticipant(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertCan(actor, "events.manage");
  const data = parse(addParticipantSchema, input);
  try {
    return await db.transaction(async (tx) => {
      const ev = await lockEvent(tx, data.eventId);
      if (ev.status === "cancelled") throw conflict("This event is cancelled.");
      let label: string;
      if (data.userId) {
        const [m] = await tx
          .select({ status: clubMemberships.status, name: users.name })
          .from(users)
          .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
          .where(eq(users.id, data.userId));
        if (!m) throw notFound("Member");
        if (m.status !== "active") throw conflict("Only active club members can be added to an event team.");
        label = m.name;
      } else {
        const [b] = await tx.select({ status: bands.status, name: bands.name }).from(bands).where(eq(bands.id, data.bandId!));
        if (!b) throw notFound("Band");
        if (b.status !== "approved") throw conflict("Only approved bands can be added to an event.");
        label = b.name;
      }
      const [row] = await tx
        .insert(eventParticipants)
        .values({
          eventId: data.eventId,
          userId: data.userId ?? null,
          bandId: data.bandId ?? null,
          role: data.role,
          addedBy: actor.userId,
        })
        .returning({ id: eventParticipants.id });
      await audit(tx, {
        actorId: actor.userId,
        action: "event.participant_add",
        entityType: "event",
        entityId: data.eventId,
        metadata: { userId: data.userId ?? null, bandId: data.bandId ?? null, role: data.role, label },
      });
      if (ev.status === "published") {
        const recipients = data.userId
          ? [data.userId]
          : (
              await tx
                .select({ userId: bandMembers.userId })
                .from(bandMembers)
                .where(and(eq(bandMembers.bandId, data.bandId!), isNull(bandMembers.leftAt)))
            ).map((r) => r.userId);
        await notify(tx, {
          userIds: recipients,
          category: "event",
          title: data.userId ? `You're on the team for ${ev.title}` : `${label} is on the line-up for ${ev.title}`,
          body: `Role: ${data.role}`,
          href: `/events/${ev.slug}`,
          dedupeKey: `event-participant:${row!.id}`,
          exceptUserId: actor.userId,
        });
      }
      return row!;
    });
  } catch (err) {
    if (pgCode(err) === "23505") throw conflict("They already have that role for this event.");
    throw err;
  }
}

export async function removeParticipant(db: DB, actor: Actor, participantId: string): Promise<void> {
  assertCan(actor, "events.manage");
  if (!UUID_RE.test(participantId)) throw notFound("Participant");
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(eventParticipants).where(eq(eventParticipants.id, participantId)).for("update");
    if (!p) throw notFound("Participant");
    const ev = await lockEvent(tx, p.eventId);
    if (p.attended) await undoParticipantActivity(tx, ev, p);
    await tx.delete(eventParticipants).where(eq(eventParticipants.id, participantId));
    await audit(tx, {
      actorId: actor.userId,
      action: "event.participant_remove",
      entityType: "event",
      entityId: p.eventId,
      metadata: { userId: p.userId, bandId: p.bandId, role: p.role, wasAttended: p.attended },
    });
  });
}

/** Does another attended team row of this user (directly) still justify an activity of `kind`? */
async function otherAttendedRowJustifies(tx: Executor, ev: EventRow, userId: string, kind: ActivityKind, excludeId: string) {
  const rows = await tx
    .select({ role: eventParticipants.role })
    .from(eventParticipants)
    .where(
      and(
        eq(eventParticipants.eventId, ev.id),
        eq(eventParticipants.userId, userId),
        eq(eventParticipants.attended, true),
        ne(eventParticipants.id, excludeId),
      ),
    );
  return rows.some((r) => kindForRole(r.role) === kind);
}

async function applyParticipantActivity(tx: Executor, ev: EventRow, p: ParticipantRow, verifiedBy: string) {
  const kind = kindForRole(p.role);
  const minutes = countedMinutes(ev);
  if (p.userId) {
    await recordEventActivity(tx, {
      userId: p.userId,
      eventId: ev.id,
      type: kind,
      occurredAt: ev.startsAt,
      durationMinutes: minutes,
      description: ev.title,
      verifiedBy,
    });
    return;
  }
  const bandId = p.bandId!;
  const members = await tx
    .select({ userId: bandMembers.userId })
    .from(bandMembers)
    .innerJoin(clubMemberships, eq(clubMemberships.userId, bandMembers.userId))
    .where(and(eq(bandMembers.bandId, bandId), isNull(bandMembers.leftAt), eq(clubMemberships.status, "active")));
  for (const m of members) {
    await recordEventActivity(tx, {
      userId: m.userId,
      eventId: ev.id,
      type: kind,
      occurredAt: ev.startsAt,
      durationMinutes: minutes,
      description: ev.title,
      bandId,
      verifiedBy,
    });
  }
  await tx
    .insert(bandActivities)
    .values({
      bandId,
      type: kind,
      occurredOn: localDateOf(ev.startsAt),
      occurredAt: ev.startsAt,
      durationMinutes: minutes,
      attendees: members.length,
      eventId: ev.id,
      description: ev.title,
    })
    .onConflictDoUpdate({
      target: [bandActivities.bandId, bandActivities.eventId],
      targetWhere: sql`${bandActivities.eventId} IS NOT NULL`,
      set: { attendees: members.length, type: kind },
    });
}

async function undoParticipantActivity(tx: Executor, ev: EventRow, p: ParticipantRow) {
  const kind = kindForRole(p.role);
  if (p.userId) {
    if (await otherAttendedRowJustifies(tx, ev, p.userId, kind, p.id)) return;
    await tx
      .delete(memberActivities)
      .where(
        and(
          eq(memberActivities.userId, p.userId),
          eq(memberActivities.eventId, ev.id),
          eq(memberActivities.type, kind),
          isNull(memberActivities.bandId),
        ),
      );
    return;
  }
  const bandId = p.bandId!;
  // Another attended row of the same band (different role) keeps the band's activity alive.
  const others = await tx
    .select({ id: eventParticipants.id })
    .from(eventParticipants)
    .where(
      and(
        eq(eventParticipants.eventId, ev.id),
        eq(eventParticipants.bandId, bandId),
        eq(eventParticipants.attended, true),
        ne(eventParticipants.id, p.id),
      ),
    );
  await tx
    .delete(memberActivities)
    .where(
      and(eq(memberActivities.eventId, ev.id), eq(memberActivities.bandId, bandId), eq(memberActivities.type, kind)),
    );
  if (others.length === 0) {
    await tx.delete(bandActivities).where(and(eq(bandActivities.bandId, bandId), eq(bandActivities.eventId, ev.id)));
  }
}

/**
 * Admin confirmation that a team member / band actually showed up. This — not the RSVP —
 * is what feeds the contribution graph.
 */
export async function setParticipantAttended(
  db: DB,
  actor: Actor,
  participantId: string,
  attended: boolean,
): Promise<{ recorded: boolean }> {
  assertCan(actor, "events.manage");
  if (!UUID_RE.test(participantId)) throw notFound("Participant");
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(eventParticipants).where(eq(eventParticipants.id, participantId)).for("update");
    if (!p) throw notFound("Participant");
    const ev = await lockEvent(tx, p.eventId);
    if (ev.status === "draft" || ev.status === "cancelled") {
      throw conflict("Attendance can only be recorded for published or completed events.");
    }
    if (attended && ev.startsAt > new Date()) throw conflict("This event hasn't started yet.");
    if (p.attended === attended) return { recorded: false };
    await tx.update(eventParticipants).set({ attended }).where(eq(eventParticipants.id, participantId));
    const settings = await getSettings(tx);
    let recorded = false;
    if (attended) {
      if (settings.activity.countEvents) {
        await applyParticipantActivity(tx, ev, p, actor.userId);
        recorded = true;
      }
    } else {
      await undoParticipantActivity(tx, ev, p);
    }
    await audit(tx, {
      actorId: actor.userId,
      action: attended ? "event.participant_attended" : "event.participant_unattended",
      entityType: "event",
      entityId: ev.id,
      metadata: { participantId, userId: p.userId, bandId: p.bandId, role: p.role },
    });
    return { recorded };
  });
}

/**
 * Confirm (or undo) that a registered member attended. The verified activity row is the
 * attendance record: there is no separate "attended" flag on registrations.
 */
export async function markRegistrantAttended(
  db: DB,
  actor: Actor,
  eventId: string,
  userId: string,
  attended: boolean,
): Promise<{ recorded: boolean }> {
  assertCan(actor, "events.manage");
  if (!UUID_RE.test(eventId)) throw notFound("Event");
  return db.transaction(async (tx) => {
    const ev = await lockEvent(tx, eventId);
    if (ev.status === "draft" || ev.status === "cancelled") {
      throw conflict("Attendance can only be recorded for published or completed events.");
    }
    const [reg] = await tx
      .select({ status: eventRegistrations.status })
      .from(eventRegistrations)
      .where(and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.userId, userId)));
    if (!reg || reg.status === "cancelled") throw conflict("That member isn't registered for this event.");
    let recorded = false;
    if (attended) {
      if (ev.startsAt > new Date()) throw conflict("This event hasn't started yet.");
      const settings = await getSettings(tx);
      if (settings.activity.countEvents) {
        await recordEventActivity(tx, {
          userId,
          eventId,
          type: "event_participation",
          occurredAt: ev.startsAt,
          durationMinutes: countedMinutes(ev),
          description: ev.title,
          verifiedBy: actor.userId,
        });
        recorded = true;
      }
    } else if (!(await otherAttendedRowJustifies(tx, ev, userId, "event_participation", "00000000-0000-0000-0000-000000000000"))) {
      await tx
        .delete(memberActivities)
        .where(
          and(
            eq(memberActivities.userId, userId),
            eq(memberActivities.eventId, eventId),
            eq(memberActivities.type, "event_participation"),
            isNull(memberActivities.bandId),
          ),
        );
    }
    await audit(tx, {
      actorId: actor.userId,
      action: attended ? "event.registrant_attended" : "event.registrant_unattended",
      entityType: "event",
      entityId: eventId,
      metadata: { userId, recorded },
    });
    return { recorded };
  });
}

/* ─────────────────────────────── RSVP ─────────────────────────────── */

export async function rsvp(
  db: DB,
  actor: Actor,
  input: unknown,
): Promise<{ status: "going" | "interested" | "cancelled" }> {
  assertActiveMember(actor);
  const data = parse(rsvpSchema, input);
  return db.transaction(async (tx) => {
    // Row lock serialises concurrent RSVPs for the same event, so capacity can't be oversold.
    const ev = await lockEvent(tx, data.eventId);
    if (ev.status === "draft") throw notFound("Event");
    const [existing] = await tx
      .select({ status: eventRegistrations.status })
      .from(eventRegistrations)
      .where(and(eq(eventRegistrations.eventId, ev.id), eq(eventRegistrations.userId, actor.userId)));

    if (data.status === "cancelled") {
      if (existing && existing.status !== "cancelled") {
        await tx
          .update(eventRegistrations)
          .set({ status: "cancelled" })
          .where(and(eq(eventRegistrations.eventId, ev.id), eq(eventRegistrations.userId, actor.userId)));
      }
      return { status: "cancelled" as const };
    }

    if (ev.status !== "published") throw conflict(`This event is ${ev.status}.`);
    if (ev.endsAt <= new Date()) throw conflict("This event has already ended.");
    if (!ev.registrationOpen) throw conflict("Registration for this event is closed.");
    if (existing?.status === data.status) return { status: data.status };

    if (data.status === "going" && ev.capacity !== null) {
      const [{ n } = { n: 0 }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(eventRegistrations)
        .where(and(eq(eventRegistrations.eventId, ev.id), eq(eventRegistrations.status, "going")));
      if (n >= ev.capacity) throw conflict("This event is full.");
    }
    await tx
      .insert(eventRegistrations)
      .values({ eventId: ev.id, userId: actor.userId, status: data.status })
      .onConflictDoUpdate({
        target: [eventRegistrations.eventId, eventRegistrations.userId],
        set: { status: data.status, updatedAt: new Date() },
      });
    return { status: data.status };
  });
}

/* ────────────────────────────── Queries ────────────────────────────── */

export type EventSummary = {
  id: string;
  slug: string;
  title: string;
  type: EventRow["type"];
  description: string;
  venue: string;
  startsAt: Date;
  endsAt: Date;
  status: EventRow["status"];
  registrationOpen: boolean;
  capacity: number | null;
  accentColor: string;
  goingCount: number;
  interestedCount: number;
  seatsLeft: number | null;
  myRsvp: "going" | "interested" | null;
};

/**
 * Drizzle drops the table qualifier from columns inside sql`` when a query has no joins,
 * which would make a bare "id" bind to the subquery's own table. Always qualify explicitly.
 */
const EVENT_ID = sql.raw(`"events"."id"`);

const goingCount = sql<number>`(SELECT count(*)::int FROM ${eventRegistrations} r WHERE r.event_id = ${EVENT_ID} AND r.status = 'going')`;
const interestedCount = sql<number>`(SELECT count(*)::int FROM ${eventRegistrations} r WHERE r.event_id = ${EVENT_ID} AND r.status = 'interested')`;

function summaryColumns(viewerId: string) {
  return {
    id: events.id,
    slug: events.slug,
    title: events.title,
    type: events.type,
    description: events.description,
    venue: events.venue,
    startsAt: events.startsAt,
    endsAt: events.endsAt,
    status: events.status,
    registrationOpen: events.registrationOpen,
    capacity: events.capacity,
    accentColor: events.accentColor,
    goingCount,
    interestedCount,
    myRsvp: sql<
      "going" | "interested" | "cancelled" | null
    >`(SELECT r.status FROM ${eventRegistrations} r WHERE r.event_id = ${EVENT_ID} AND r.user_id = ${viewerId})`,
  };
}

type RawSummary = Omit<EventSummary, "seatsLeft" | "myRsvp"> & { myRsvp: "going" | "interested" | "cancelled" | null };
const toSummary = (r: RawSummary): EventSummary => ({
  ...r,
  myRsvp: r.myRsvp === "cancelled" ? null : r.myRsvp,
  seatsLeft: r.capacity === null ? null : Math.max(0, r.capacity - r.goingCount),
});

/** Members see published / completed / cancelled events; event managers also see drafts. */
export async function listEvents(db: Executor, viewer: Actor, input: unknown = {}): Promise<EventSummary[]> {
  assertActiveMember(viewer);
  const opts = parse(listEventsSchema, input ?? {});
  const now = new Date();
  const manager = can(viewer, "events.manage");
  const rows = await db
    .select(summaryColumns(viewer.userId))
    .from(events)
    .where(
      and(
        manager ? undefined : ne(events.status, "draft"),
        opts.type ? eq(events.type, opts.type) : undefined,
        opts.scope === "upcoming"
          ? and(gt(events.endsAt, now), manager ? undefined : ne(events.status, "cancelled"))
          : undefined,
        opts.scope === "past" ? lte(events.endsAt, now) : undefined,
      ),
    )
    .orderBy(opts.scope === "past" ? desc(events.startsAt) : asc(events.startsAt))
    .limit(200);
  return rows.map(toSummary);
}

export type EventPerson = {
  participantId: string;
  role: ParticipantRow["role"];
  attended: boolean;
  kind: "member" | "band";
  userId: string | null;
  bandId: string | null;
  name: string;
  image: string | null;
  bandSlug: string | null;
};

export type EventDetail = EventSummary & {
  publishedAt: Date | null;
  createdAt: Date;
  canManage: boolean;
  isOver: boolean;
  participants: Record<ParticipantRow["role"], EventPerson[]>;
};

export async function getEvent(db: Executor, viewer: Actor, idOrSlug: string): Promise<EventDetail> {
  assertActiveMember(viewer);
  const manager = can(viewer, "events.manage");
  const key = String(idOrSlug ?? "").trim();
  const [row] = await db
    .select({ ...summaryColumns(viewer.userId), publishedAt: events.publishedAt, createdAt: events.createdAt })
    .from(events)
    .where(UUID_RE.test(key) ? eq(events.id, key) : eq(events.slug, key.toLowerCase()));
  if (!row || (row.status === "draft" && !manager)) throw notFound("Event");

  const people = await db
    .select({
      participantId: eventParticipants.id,
      role: eventParticipants.role,
      attended: eventParticipants.attended,
      userId: eventParticipants.userId,
      bandId: eventParticipants.bandId,
      userName: users.name,
      displayName: userProfiles.displayName,
      avatarUrl: userProfiles.avatarUrl,
      userImage: users.image,
      bandName: bands.name,
      bandSlug: bands.slug,
      bandLogo: bands.logoUrl,
    })
    .from(eventParticipants)
    .leftJoin(users, eq(users.id, eventParticipants.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, eventParticipants.userId))
    .leftJoin(bands, eq(bands.id, eventParticipants.bandId))
    .where(eq(eventParticipants.eventId, row.id))
    .orderBy(asc(eventParticipants.createdAt));

  const participants: EventDetail["participants"] = { performer: [], organizer: [], volunteer: [], crew: [] };
  for (const p of people) {
    participants[p.role].push({
      participantId: p.participantId,
      role: p.role,
      attended: p.attended,
      kind: p.bandId ? "band" : "member",
      userId: p.userId,
      bandId: p.bandId,
      name: p.bandId ? (p.bandName ?? "Band") : (p.displayName ?? p.userName ?? "Member"),
      image: p.bandId ? p.bandLogo : (p.avatarUrl ?? p.userImage),
      bandSlug: p.bandSlug,
    });
  }
  const { publishedAt, createdAt, ...summary } = row;
  return {
    ...toSummary(summary),
    publishedAt,
    createdAt,
    canManage: manager,
    isOver: row.endsAt <= new Date(),
    participants,
  };
}

export async function listEventsAdmin(db: Executor, actor: Actor) {
  assertCan(actor, "events.manage");
  const rows = await db
    .select({
      ...summaryColumns(actor.userId),
      publishedAt: events.publishedAt,
      createdAt: events.createdAt,
      participantCount: sql<number>`(SELECT count(*)::int FROM ${eventParticipants} p WHERE p.event_id = ${EVENT_ID})`,
    })
    .from(events)
    .orderBy(desc(events.startsAt))
    .limit(500);
  return rows.map(({ publishedAt, createdAt, participantCount, ...s }) => ({
    ...toSummary(s),
    publishedAt,
    createdAt,
    participantCount,
  }));
}

export async function listEventRegistrations(db: Executor, actor: Actor, eventId: string) {
  assertCan(actor, "events.manage");
  if (!UUID_RE.test(eventId)) throw notFound("Event");
  const rows = await db
    .select({
      userId: eventRegistrations.userId,
      status: eventRegistrations.status,
      registeredAt: eventRegistrations.registeredAt,
      name: users.name,
      displayName: userProfiles.displayName,
      email: users.email,
      avatarUrl: userProfiles.avatarUrl,
      image: users.image,
      attended: sql<boolean>`EXISTS (SELECT 1 FROM ${memberActivities} a WHERE a.user_id = ${eventRegistrations.userId} AND a.event_id = ${eventRegistrations.eventId} AND a.type = 'event_participation' AND a.band_id IS NULL)`,
    })
    .from(eventRegistrations)
    .innerJoin(users, eq(users.id, eventRegistrations.userId))
    .leftJoin(userProfiles, eq(userProfiles.userId, eventRegistrations.userId))
    .where(eq(eventRegistrations.eventId, eventId))
    .orderBy(asc(eventRegistrations.registeredAt));
  return rows.map((r) => ({
    userId: r.userId,
    status: r.status,
    registeredAt: r.registeredAt,
    name: r.displayName ?? r.name,
    email: r.email,
    image: r.avatarUrl ?? r.image,
    attended: r.attended,
  }));
}

/** Published + completed events overlapping [from, to) — for the combined room/event calendar. */
export async function getCalendarEvents(db: Executor, range: { from: Date; to: Date }) {
  return db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      type: events.type,
      venue: events.venue,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      status: events.status,
      accentColor: events.accentColor,
    })
    .from(events)
    .where(
      and(inArray(events.status, ["published", "completed"]), lt(events.startsAt, range.to), gt(events.endsAt, range.from)),
    )
    .orderBy(asc(events.startsAt));
}

/** Events the member has RSVP'd to or is on the team for (directly or through a band). */
export async function listMyEvents(db: Executor, userId: string, opts: { upcomingOnly?: boolean } = {}) {
  const now = new Date();
  const rows = await db
    .select({
      id: events.id,
      slug: events.slug,
      title: events.title,
      type: events.type,
      venue: events.venue,
      startsAt: events.startsAt,
      endsAt: events.endsAt,
      status: events.status,
      accentColor: events.accentColor,
      rsvp: sql<
        "going" | "interested" | null
      >`(SELECT r.status FROM ${eventRegistrations} r WHERE r.event_id = ${EVENT_ID} AND r.user_id = ${userId} AND r.status <> 'cancelled')`,
      teamRole: sql<ParticipantRow["role"] | null>`(
        SELECT p.role FROM ${eventParticipants} p
        WHERE p.event_id = ${EVENT_ID}
          AND (p.user_id = ${userId} OR p.band_id IN (
            SELECT bm.band_id FROM ${bandMembers} bm WHERE bm.user_id = ${userId} AND bm.left_at IS NULL))
        ORDER BY p.created_at LIMIT 1)`,
    })
    .from(events)
    .where(
      and(
        ne(events.status, "draft"),
        opts.upcomingOnly ? and(gte(events.endsAt, now), ne(events.status, "cancelled")) : undefined,
        or(
          sql`EXISTS (SELECT 1 FROM ${eventRegistrations} r WHERE r.event_id = ${EVENT_ID} AND r.user_id = ${userId} AND r.status <> 'cancelled')`,
          sql`EXISTS (SELECT 1 FROM ${eventParticipants} p WHERE p.event_id = ${EVENT_ID}
                AND (p.user_id = ${userId} OR p.band_id IN (
                  SELECT bm.band_id FROM ${bandMembers} bm WHERE bm.user_id = ${userId} AND bm.left_at IS NULL)))`,
        ),
      ),
    )
    .orderBy(opts.upcomingOnly ? asc(events.startsAt) : desc(events.startsAt))
    .limit(200);
  return rows;
}
