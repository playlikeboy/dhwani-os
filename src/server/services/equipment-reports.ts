/**
 * Equipment status board, issue reports and the repair workflow.
 *
 *   reported → acknowledged → in_progress ⇄ waiting_parts → repaired → verified → closed
 *
 * Public status (traffic light) lives on `equipment.status`. It changes only through
 * these functions, each writing an append-only `equipment_status_history` row. Marking a
 * repair "repaired" never makes an item `working`: a separate verification step does.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import type { DB, Executor } from "@/db";
import {
  clubMemberships,
  equipment,
  equipmentRepairUpdates,
  equipmentReportImages,
  equipmentReports,
  equipmentStatusHistory,
  userProfiles,
  users,
} from "@/db/schema";
import {
  createFromReportSchema,
  linkReportSchema,
  repairUpdateSchema,
  reportIssueSchema,
  setImageSchema,
  setStatusSchema,
  verifyWorkingSchema,
} from "@/lib/validation/equipment-reports";
import { assertActiveMember, assertCan, can, type Actor } from "../actor";
import { audit } from "../audit";
import { conflict, invalid, notFound } from "../errors";
import { notify, usersWithPermission } from "../notify";
import { assertOwnUploads } from "../uploads";

export type EquipmentStatus = (typeof equipment.$inferSelect)["status"];
export type RepairStatus = (typeof equipmentReports.$inferSelect)["status"];
export type Severity = (typeof equipmentReports.$inferSelect)["severity"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN: RepairStatus[] = ["reported", "acknowledged", "in_progress", "waiting_parts", "repaired"];
const DONE: RepairStatus[] = ["verified", "closed"];
/** Severities that mean "do not use" until fixed. */
const DAMAGING: Severity[] = ["partial", "not_working", "safety"];
export const SEVERITY_RANK: Record<Severity, number> = { safety: 4, not_working: 3, partial: 2, minor: 1 };

/** Allowed manual moves. `verified` is reached only via verifyRepair(). */
const TRANSITIONS: Record<RepairStatus, RepairStatus[]> = {
  reported: ["acknowledged", "in_progress", "closed"],
  acknowledged: ["in_progress", "waiting_parts", "closed"],
  in_progress: ["waiting_parts", "repaired", "closed"],
  waiting_parts: ["in_progress", "repaired", "closed"],
  repaired: ["in_progress"],
  verified: ["closed"],
  closed: [],
};

export const REPAIR_STATUS_LABEL: Record<RepairStatus, string> = {
  reported: "Reported",
  acknowledged: "Acknowledged",
  in_progress: "Repair in progress",
  waiting_parts: "Waiting for parts",
  repaired: "Repaired",
  verified: "Verified working",
  closed: "Closed",
};

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const res = schema.safeParse(input);
  if (res.success) return res.data;
  const fields: Record<string, string> = {};
  for (const i of res.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
  throw invalid(res.error.issues[0]?.message ?? "Please check the form.", fields);
}

const displayName = sql<string>`coalesce(${userProfiles.displayName}, ${users.name})`;
const imageUrl = (uploadId: string) => `/api/uploads/${uploadId}`;

async function attachImages(tx: Executor, reportId: string, uploadIds: string[], repairUpdateId: string | null) {
  if (uploadIds.length === 0) return;
  const used = await tx
    .select({ id: equipmentReportImages.uploadId })
    .from(equipmentReportImages)
    .where(inArray(equipmentReportImages.uploadId, uploadIds));
  if (used.length > 0) throw invalid("A photo is already attached elsewhere. Please upload it again.");
  await tx.insert(equipmentReportImages).values(uploadIds.map((uploadId) => ({ reportId, uploadId, repairUpdateId })));
}

/** Change the public status of an item (row must be locked by caller). Writes history. */
async function changeStatus(
  tx: Executor,
  item: typeof equipment.$inferSelect,
  to: EquipmentStatus,
  reason: string,
  changedBy: string | null,
  reportId: string | null,
  verified = false,
) {
  if (item.status === to && !verified) return false;
  const now = new Date();
  await tx
    .update(equipment)
    .set({ status: to, statusUpdatedAt: now, updatedAt: now, ...(verified ? { lastVerifiedAt: now } : {}) })
    .where(eq(equipment.id, item.id));
  await tx.insert(equipmentStatusHistory).values({
    equipmentId: item.id,
    fromStatus: item.status,
    toStatus: to,
    reason: reason.slice(0, 500),
    reportId,
    changedBy,
  });
  item.status = to;
  return true;
}

async function lockItem(tx: Executor, id: string) {
  const [item] = await tx.select().from(equipment).where(eq(equipment.id, id)).for("update");
  if (!item) throw notFound("Equipment");
  return item;
}

async function lockReport(tx: Executor, id: string) {
  if (!UUID_RE.test(id)) throw notFound("Report");
  const [r] = await tx.select().from(equipmentReports).where(eq(equipmentReports.id, id)).for("update");
  if (!r) throw notFound("Report");
  return r;
}

/** Other unresolved reports on the item that keep it out of service. */
async function otherOpenDamaging(tx: Executor, equipmentId: string, exceptReportId: string) {
  const rows = await tx
    .select({ id: equipmentReports.id, status: equipmentReports.status })
    .from(equipmentReports)
    .where(
      and(
        eq(equipmentReports.equipmentId, equipmentId),
        inArray(equipmentReports.status, OPEN),
        inArray(equipmentReports.severity, DAMAGING),
        sql`${equipmentReports.id} <> ${exceptReportId}`,
      ),
    );
  return rows;
}

async function activeMemberIds(tx: Executor) {
  const rows = await tx.select({ id: clubMemberships.userId }).from(clubMemberships).where(eq(clubMemberships.status, "active"));
  return rows.map((r) => r.id);
}

/* ───────────────────────────── Report an issue ───────────────────────────── */

export async function reportIssue(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertActiveMember(actor);
  const data = parse(reportIssueSchema, input);
  return db.transaction(async (tx) => {
    const photoIds = await assertOwnUploads(tx, actor, data.photoIds, "equipment_report");
    let item: typeof equipment.$inferSelect | null = null;
    if (data.equipmentId) {
      item = await lockItem(tx, data.equipmentId);
      if (!item.isActive) throw invalid("That item has been retired from the inventory.");
    }
    const [report] = await tx
      .insert(equipmentReports)
      .values({
        equipmentId: item?.id ?? null,
        unlistedName: item ? null : data.unlistedName,
        description: data.description,
        severity: data.severity,
        location: data.location,
        reportedBy: actor.userId,
      })
      .returning();
    const r = report!;
    await tx.insert(equipmentRepairUpdates).values({ reportId: r.id, fromStatus: null, toStatus: "reported", note: data.description, updatedBy: actor.userId });
    await attachImages(tx, r.id, photoIds, null);

    const label = item?.name ?? data.unlistedName ?? "Equipment";
    let markedDamaged = false;
    if (item && DAMAGING.includes(data.severity) && item.status !== "under_repair") {
      markedDamaged = await changeStatus(tx, item, "damaged", `Issue reported: ${data.description}`, actor.userId, r.id);
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "equipment.issue_reported",
      entityType: "equipment_report",
      entityId: r.id,
      metadata: { equipmentId: item?.id ?? null, unlistedName: data.unlistedName, severity: data.severity, photos: photoIds.length, markedDamaged },
    });

    const team = await usersWithPermission(tx, "equipment.repair");
    const safety = data.severity === "safety";
    await notify(tx, {
      userIds: team,
      category: "equipment",
      critical: safety,
      title: safety ? `⚠ Safety issue: ${label}` : `New issue: ${label}`,
      body: `${actor.displayName}: ${data.description.slice(0, 140)}`,
      href: `/admin/equipment?tab=repairs`,
      dedupeKey: `equip-report:${r.id}`,
      exceptUserId: actor.userId,
      email: safety ? { eyebrow: "Safety concern", tone: "urgent", cta: { label: "Open repair queue", href: "/admin/equipment?tab=repairs" } } : undefined,
    });
    // Members should know before they plug in: broadcast items that are now unusable.
    if (item && (safety || (markedDamaged && data.severity === "not_working"))) {
      await notify(tx, {
        userIds: await activeMemberIds(tx),
        category: "equipment",
        critical: safety,
        title: safety ? `Do not use: ${item.name}` : `${item.name} is not working`,
        body: safety ? "Reported as a safety concern. Please leave it unplugged until it's checked." : "Marked damaged until the repair team checks it.",
        href: `/equipment/${item.id}`,
        dedupeKey: `equip-damaged:${r.id}`,
        exceptUserId: actor.userId,
      });
    }
    return { id: r.id };
  });
}

/* ───────────────────────────── Repair workflow ───────────────────────────── */

export async function updateRepairStatus(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertCan(actor, "equipment.repair");
  const data = parse(repairUpdateSchema, input);
  return db.transaction(async (tx) => {
    const photoIds = await assertOwnUploads(tx, actor, data.photoIds, "repair");
    const report = await lockReport(tx, data.reportId);
    const from = report.status;
    const to = data.toStatus;
    if (!TRANSITIONS[from].includes(to)) {
      throw conflict(`Can't move from “${REPAIR_STATUS_LABEL[from]}” to “${REPAIR_STATUS_LABEL[to]}”.`);
    }
    const [update] = await tx
      .insert(equipmentRepairUpdates)
      .values({ reportId: report.id, fromStatus: from, toStatus: to, note: data.note, updatedBy: actor.userId })
      .returning({ id: equipmentRepairUpdates.id });
    await attachImages(tx, report.id, photoIds, update!.id);
    const now = new Date();
    await tx
      .update(equipmentReports)
      .set({ status: to, updatedAt: now, ...(to === "closed" ? { closedAt: now } : {}) })
      .where(eq(equipmentReports.id, report.id));

    let item: typeof equipment.$inferSelect | null = null;
    if (report.equipmentId) {
      item = await lockItem(tx, report.equipmentId);
      if (to === "in_progress" || to === "waiting_parts") {
        await changeStatus(tx, item, "under_repair", `${REPAIR_STATUS_LABEL[to]}: ${data.note}`, actor.userId, report.id);
      } else if (to === "closed" && (await otherOpenDamaging(tx, item.id, report.id)).length === 0 && item.status !== "working") {
        // Closed without a verified repair (e.g. dismissed): status is no longer known to be
        // bad, but nobody has confirmed it works either → grey until someone verifies.
        await changeStatus(tx, item, "unknown", `Report closed without verification: ${data.note}`, actor.userId, report.id);
      }
      // `repaired` deliberately leaves the item under repair until verified.
    }
    await audit(tx, {
      actorId: actor.userId,
      action: "equipment.repair_status",
      entityType: "equipment_report",
      entityId: report.id,
      metadata: { from, to, note: data.note, photos: photoIds.length, equipmentStatus: item?.status ?? null },
    });
    const label = item?.name ?? report.unlistedName ?? "Equipment";
    if (["acknowledged", "in_progress", "repaired", "closed"].includes(to)) {
      await notify(tx, {
        userIds: [report.reportedBy],
        category: "equipment",
        title:
          to === "acknowledged"
            ? `Your report on ${label} was acknowledged`
            : to === "in_progress"
              ? `Repair started: ${label}`
              : to === "repaired"
                ? `Repair completed: ${label} — awaiting verification`
                : `Your report on ${label} was closed`,
        body: data.note.slice(0, 160),
        href: item ? `/equipment/${item.id}` : "/equipment",
        dedupeKey: `equip-update:${update!.id}`,
        exceptUserId: actor.userId,
      });
    }
    return { id: update!.id };
  });
}

/**
 * The separate verification step: someone with repair rights tests the item after a
 * repair. Works → `verified` + item `working`. Still broken → back to `in_progress`.
 */
export async function verifyRepair(db: DB, actor: Actor, input: unknown): Promise<{ id: string; working: boolean }> {
  assertCan(actor, "equipment.repair");
  const data = parse(verifyWorkingSchema, input);
  return db.transaction(async (tx) => {
    const photoIds = await assertOwnUploads(tx, actor, data.photoIds, "repair");
    const report = await lockReport(tx, data.reportId);
    if (report.status !== "repaired") throw conflict("Only a repaired item can be verified. Mark the repair as completed first.");
    const to: RepairStatus = data.works ? "verified" : "in_progress";
    const note = data.works ? data.note : `Verification failed: ${data.note}`;
    const [update] = await tx
      .insert(equipmentRepairUpdates)
      .values({ reportId: report.id, fromStatus: "repaired", toStatus: to, note, updatedBy: actor.userId })
      .returning({ id: equipmentRepairUpdates.id });
    await attachImages(tx, report.id, photoIds, update!.id);
    await tx.update(equipmentReports).set({ status: to, updatedAt: new Date() }).where(eq(equipmentReports.id, report.id));
    let working = false;
    let label = report.unlistedName ?? "Equipment";
    if (report.equipmentId) {
      const item = await lockItem(tx, report.equipmentId);
      label = item.name;
      if (data.works) {
        const others = await otherOpenDamaging(tx, item.id, report.id);
        if (others.length === 0) {
          await changeStatus(tx, item, "working", `Verified working: ${data.note}`, actor.userId, report.id, true);
          working = true;
        } else {
          // This fault is fixed but another open report still keeps the item out of service.
          await changeStatus(tx, item, others.some((o) => o.status === "in_progress" || o.status === "waiting_parts") ? "under_repair" : "damaged", `One fault verified fixed; ${others.length} other open issue(s) remain`, actor.userId, report.id);
        }
      } else {
        await changeStatus(tx, item, "under_repair", note, actor.userId, report.id);
      }
    }
    await audit(tx, {
      actorId: actor.userId,
      action: data.works ? "equipment.verified_working" : "equipment.verification_failed",
      entityType: "equipment_report",
      entityId: report.id,
      metadata: { note: data.note, working },
    });
    await notify(tx, {
      userIds: [report.reportedBy],
      category: "equipment",
      title: data.works ? `${label} verified working` : `${label} still needs work`,
      body: data.note.slice(0, 160),
      href: report.equipmentId ? `/equipment/${report.equipmentId}` : "/equipment",
      dedupeKey: `equip-update:${update!.id}`,
      exceptUserId: actor.userId,
    });
    return { id: update!.id, working };
  });
}

/* ───────────────────────────── Unlisted gear ───────────────────────────── */

export async function linkReportToEquipment(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "equipment.manage");
  const data = parse(linkReportSchema, input);
  await db.transaction(async (tx) => {
    const report = await lockReport(tx, data.reportId);
    if (report.equipmentId) throw conflict("This report is already linked to an item.");
    const item = await lockItem(tx, data.equipmentId);
    await tx.update(equipmentReports).set({ equipmentId: item.id, updatedAt: new Date() }).where(eq(equipmentReports.id, report.id));
    if (OPEN.includes(report.status) && DAMAGING.includes(report.severity)) {
      const to: EquipmentStatus = report.status === "in_progress" || report.status === "waiting_parts" || report.status === "repaired" ? "under_repair" : "damaged";
      if (item.status !== "under_repair" || to === "under_repair") await changeStatus(tx, item, to, `Linked report: ${report.description}`, actor.userId, report.id);
    }
    await audit(tx, { actorId: actor.userId, action: "equipment.report_linked", entityType: "equipment_report", entityId: report.id, metadata: { equipmentId: item.id, unlistedName: report.unlistedName } });
  });
}

export async function createEquipmentFromReport(db: DB, actor: Actor, input: unknown): Promise<{ id: string }> {
  assertCan(actor, "equipment.manage");
  const data = parse(createFromReportSchema, input);
  const id = await db.transaction(async (tx) => {
    const report = await lockReport(tx, data.reportId);
    if (report.equipmentId) throw conflict("This report is already linked to an item.");
    const [item] = await tx
      .insert(equipment)
      .values({ name: data.name, category: data.category, brand: data.brand, storageLocation: data.storageLocation, quantity: 1, status: "unknown" })
      .returning({ id: equipment.id });
    await audit(tx, { actorId: actor.userId, action: "equipment.created_from_report", entityType: "equipment", entityId: item!.id, metadata: { reportId: report.id, name: data.name } });
    return item!.id;
  });
  await linkReportToEquipment(db, actor, { reportId: data.reportId, equipmentId: id });
  return { id };
}

/* ───────────────────────────── Overrides ───────────────────────────── */

/** Manual status change with a reason (e.g. a spot-check of grey items). Always audited. */
export async function setEquipmentStatus(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "equipment.repair");
  const data = parse(setStatusSchema, input);
  await db.transaction(async (tx) => {
    const item = await lockItem(tx, data.equipmentId);
    if (data.status === "working") {
      const open = await tx
        .select({ id: equipmentReports.id })
        .from(equipmentReports)
        .where(and(eq(equipmentReports.equipmentId, item.id), inArray(equipmentReports.status, OPEN), inArray(equipmentReports.severity, DAMAGING)));
      if (open.length > 0) throw conflict("This item has open damage reports. Verify or close them before marking it working.");
    }
    const from = item.status;
    const changed = await changeStatus(tx, item, data.status, data.reason, actor.userId, null, data.status === "working");
    if (!changed) throw conflict("The item already has that status.");
    await audit(tx, { actorId: actor.userId, action: "equipment.status_set", entityType: "equipment", entityId: item.id, metadata: { from, to: data.status, reason: data.reason } });
  });
}

export async function setEquipmentImage(db: DB, actor: Actor, input: unknown): Promise<void> {
  assertCan(actor, "equipment.manage");
  const data = parse(setImageSchema, input);
  await db.transaction(async (tx) => {
    if (data.uploadId) await assertOwnUploads(tx, actor, [data.uploadId], "equipment");
    const item = await lockItem(tx, data.equipmentId);
    await tx.update(equipment).set({ imageUploadId: data.uploadId, updatedAt: new Date() }).where(eq(equipment.id, item.id));
    await audit(tx, { actorId: actor.userId, action: "equipment.image_set", entityType: "equipment", entityId: item.id, metadata: { uploadId: data.uploadId } });
  });
}

/* ───────────────────────────── Reads ───────────────────────────── */

export type ReportSummary = {
  id: string;
  severity: Severity;
  status: RepairStatus;
  description: string;
  reporterName: string;
  createdAt: Date;
  photoCount: number;
};

/** Latest unresolved report per item, for the status board. */
export async function openReportSummaries(db: Executor, equipmentIds: string[]): Promise<Map<string, ReportSummary & { openCount: number }>> {
  if (equipmentIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: equipmentReports.id,
      equipmentId: equipmentReports.equipmentId,
      severity: equipmentReports.severity,
      status: equipmentReports.status,
      description: equipmentReports.description,
      createdAt: equipmentReports.createdAt,
      reporterName: displayName,
      photoCount: sql<number>`(SELECT count(*)::int FROM equipment_report_images i WHERE i.report_id = ${equipmentReports.id})`,
    })
    .from(equipmentReports)
    .innerJoin(users, eq(users.id, equipmentReports.reportedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentReports.reportedBy))
    .where(and(inArray(equipmentReports.equipmentId, equipmentIds), inArray(equipmentReports.status, OPEN)))
    .orderBy(desc(equipmentReports.createdAt));
  const out = new Map<string, ReportSummary & { openCount: number }>();
  for (const r of rows) {
    const key = r.equipmentId!;
    const cur = out.get(key);
    if (cur) cur.openCount++;
    else out.set(key, { id: r.id, severity: r.severity, status: r.status, description: r.description, reporterName: r.reporterName, createdAt: r.createdAt, photoCount: r.photoCount, openCount: 1 });
  }
  return out;
}

export type TimelineEntry = {
  id: string;
  fromStatus: RepairStatus | null;
  toStatus: RepairStatus;
  note: string;
  byName: string;
  byImage: string | null;
  at: Date;
  photos: string[];
};

export type ReportDetail = {
  id: string;
  equipmentId: string | null;
  unlistedName: string | null;
  description: string;
  severity: Severity;
  location: string | null;
  status: RepairStatus;
  reporterName: string;
  reporterImage: string | null;
  createdAt: Date;
  closedAt: Date | null;
  photos: string[];
  timeline: TimelineEntry[];
};

async function loadReports(db: Executor, where: ReturnType<typeof and>): Promise<ReportDetail[]> {
  const reports = await db
    .select({
      r: equipmentReports,
      reporterName: displayName,
      reporterImage: users.image,
    })
    .from(equipmentReports)
    .innerJoin(users, eq(users.id, equipmentReports.reportedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentReports.reportedBy))
    .where(where)
    .orderBy(desc(equipmentReports.createdAt));
  if (reports.length === 0) return [];
  const ids = reports.map((r) => r.r.id);
  const updates = await db
    .select({
      id: equipmentRepairUpdates.id,
      reportId: equipmentRepairUpdates.reportId,
      fromStatus: equipmentRepairUpdates.fromStatus,
      toStatus: equipmentRepairUpdates.toStatus,
      note: equipmentRepairUpdates.note,
      at: equipmentRepairUpdates.createdAt,
      byName: displayName,
      byImage: users.image,
    })
    .from(equipmentRepairUpdates)
    .innerJoin(users, eq(users.id, equipmentRepairUpdates.updatedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentRepairUpdates.updatedBy))
    .where(inArray(equipmentRepairUpdates.reportId, ids))
    .orderBy(asc(equipmentRepairUpdates.createdAt), asc(equipmentRepairUpdates.id));
  const images = await db
    .select({ reportId: equipmentReportImages.reportId, updateId: equipmentReportImages.repairUpdateId, uploadId: equipmentReportImages.uploadId })
    .from(equipmentReportImages)
    .where(inArray(equipmentReportImages.reportId, ids))
    .orderBy(asc(equipmentReportImages.createdAt));
  return reports.map(({ r, reporterName, reporterImage }) => ({
    id: r.id,
    equipmentId: r.equipmentId,
    unlistedName: r.unlistedName,
    description: r.description,
    severity: r.severity,
    location: r.location,
    status: r.status,
    reporterName,
    reporterImage,
    createdAt: r.createdAt,
    closedAt: r.closedAt,
    photos: images.filter((i) => i.reportId === r.id && !i.updateId).map((i) => imageUrl(i.uploadId)),
    timeline: updates
      .filter((u) => u.reportId === r.id)
      .map((u) => ({
        id: u.id,
        fromStatus: u.fromStatus,
        toStatus: u.toStatus,
        note: u.note,
        byName: u.byName,
        byImage: u.byImage,
        at: u.at,
        photos: images.filter((i) => i.updateId === u.id).map((i) => imageUrl(i.uploadId)),
      })),
  }));
}

export type StatusHistoryEntry = { id: string; fromStatus: EquipmentStatus | null; toStatus: EquipmentStatus; reason: string; byName: string | null; at: Date };

/** Everything a member sees on /equipment/[id]. */
export async function getEquipmentStatusDetail(db: Executor, viewer: Actor, equipmentId: string) {
  assertActiveMember(viewer);
  if (!UUID_RE.test(equipmentId)) throw notFound("Equipment");
  const [item] = await db.select().from(equipment).where(eq(equipment.id, equipmentId));
  if (!item || (!item.isActive && !can(viewer, "equipment.manage"))) throw notFound("Equipment");
  const reports = await loadReports(db, and(eq(equipmentReports.equipmentId, equipmentId)));
  const history = await db
    .select({
      id: equipmentStatusHistory.id,
      fromStatus: equipmentStatusHistory.fromStatus,
      toStatus: equipmentStatusHistory.toStatus,
      reason: equipmentStatusHistory.reason,
      at: equipmentStatusHistory.createdAt,
      byName: sql<string | null>`coalesce(${userProfiles.displayName}, ${users.name})`,
    })
    .from(equipmentStatusHistory)
    .leftJoin(users, eq(users.id, equipmentStatusHistory.changedBy))
    .leftJoin(userProfiles, eq(userProfiles.userId, equipmentStatusHistory.changedBy))
    .where(eq(equipmentStatusHistory.equipmentId, equipmentId))
    .orderBy(desc(equipmentStatusHistory.createdAt))
    .limit(50);
  return {
    item: {
      id: item.id,
      name: item.name,
      category: item.category,
      brand: item.brand,
      image: item.imageUploadId ? imageUrl(item.imageUploadId) : item.imageUrl,
      quantity: item.quantity,
      storageLocation: item.storageLocation,
      notes: item.notes,
      status: item.status,
      statusUpdatedAt: item.statusUpdatedAt,
      lastVerifiedAt: item.lastVerifiedAt,
      isActive: item.isActive,
    },
    openReports: reports.filter((r) => OPEN.includes(r.status)),
    pastReports: reports.filter((r) => DONE.includes(r.status)),
    history: history as StatusHistoryEntry[],
    canRepair: can(viewer, "equipment.repair"),
    canManage: can(viewer, "equipment.manage"),
  };
}

export async function getReport(db: Executor, viewer: Actor, reportId: string): Promise<ReportDetail> {
  assertActiveMember(viewer);
  if (!UUID_RE.test(reportId)) throw notFound("Report");
  const [r] = await loadReports(db, and(eq(equipmentReports.id, reportId)));
  if (!r) throw notFound("Report");
  return r;
}

/** Repair queue: open reports, most severe first, then oldest. */
export async function listRepairQueue(db: Executor, actor: Actor, opts: { includeDone?: boolean } = {}) {
  assertCan(actor, "equipment.repair");
  const reports = await loadReports(db, and(opts.includeDone ? undefined : inArray(equipmentReports.status, OPEN)));
  const itemIds = [...new Set(reports.map((r) => r.equipmentId).filter((x): x is string => Boolean(x)))];
  const items = itemIds.length
    ? await db.select({ id: equipment.id, name: equipment.name, category: equipment.category, status: equipment.status }).from(equipment).where(inArray(equipment.id, itemIds))
    : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  return reports
    .map((r) => ({ ...r, item: r.equipmentId ? (byId.get(r.equipmentId) ?? null) : null }))
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.createdAt.getTime() - b.createdAt.getTime());
}

/** Reports a member filed (for "my reports"). */
export async function listMyReports(db: Executor, actor: Actor) {
  assertActiveMember(actor);
  return loadReports(db, and(eq(equipmentReports.reportedBy, actor.userId)));
}

/** Counts for the board header. */
export async function statusCounts(db: Executor): Promise<Record<EquipmentStatus, number>> {
  const rows = await db
    .select({ status: equipment.status, n: sql<number>`count(*)::int` })
    .from(equipment)
    .where(eq(equipment.isActive, true))
    .groupBy(equipment.status);
  const out: Record<EquipmentStatus, number> = { working: 0, damaged: 0, under_repair: 0, unknown: 0 };
  for (const r of rows) out[r.status] = r.n;
  return out;
}
