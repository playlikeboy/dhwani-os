import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { equipment, equipmentReportImages, equipmentStatusHistory, notifications, uploads } from "@/db/schema";
import {
  createEquipmentFromReport,
  getEquipmentStatusDetail,
  linkReportToEquipment,
  listRepairQueue,
  reportIssue,
  setEquipmentStatus,
  statusCounts,
  updateRepairStatus,
  verifyRepair,
} from "@/server/services/equipment-reports";
import { listEquipment } from "@/server/services/equipment";
import { MAX_UPLOAD_BYTES, saveImageUpload, sniffImage } from "@/server/uploads";
import type { Actor } from "@/server/actor";
import { closeDb, db, member, resetDb } from "../helpers";

let admin: Actor;
let rahul: Actor;
let priya: Actor;
let ampId: string;

const png = (color: string, w = 40, h = 30) =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer();

async function photo(actor: Actor, purpose: "equipment_report" | "repair" = "equipment_report") {
  return (await saveImageUpload(db, actor, { bytes: await png("#c6f432"), name: "p.png" }, purpose)).id;
}

beforeEach(async () => {
  await resetDb();
  admin = await member({ role: "admin", name: "Admin" });
  rahul = await member({ name: "Rahul" });
  priya = await member({ name: "Priya" });
  const [amp] = await db.insert(equipment).values({ name: "Marshall amp", category: "amplifier", status: "working" }).returning();
  ampId = amp!.id;
});
afterAll(closeDb);

const itemStatus = async () => (await db.select({ s: equipment.status }).from(equipment).where(eq(equipment.id, ampId)))[0]!.s;

describe("uploads", () => {
  it("re-encodes images to webp and strips size beyond 1600px", async () => {
    const big = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#ff0000" } }).jpeg().toBuffer();
    const saved = await saveImageUpload(db, rahul, { bytes: big }, "equipment_report");
    expect(saved.width).toBe(1600);
    const [row] = await db.select().from(uploads).where(eq(uploads.id, saved.id));
    expect(row!.mime).toBe("image/webp");
    expect(sniffImage(row!.data)).toBe("webp");
  });

  it("rejects non-images, spoofed files and oversized uploads", async () => {
    await expect(saveImageUpload(db, rahul, { bytes: Buffer.from("<script>alert(1)</script> not an image") }, "equipment_report")).rejects.toThrow(/Only JPEG/);
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
    await expect(saveImageUpload(db, rahul, { bytes: fakePng }, "equipment_report")).rejects.toThrow(/damaged/);
    await expect(saveImageUpload(db, rahul, { bytes: Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0xff) }, "equipment_report")).rejects.toThrow(/8 MB/);
  });

  it("pending members cannot upload", async () => {
    const pending = await member({ status: "pending" });
    await expect(saveImageUpload(db, pending, { bytes: await png("#000") }, "equipment_report")).rejects.toThrow();
  });
});

describe("equipment issue reports", () => {
  it("member submits a damage report with multiple photos; item turns red; repair team notified", async () => {
    const photos = [await photo(rahul), await photo(rahul), await photo(rahul)];
    const { id } = await reportIssue(db, rahul, { equipmentId: ampId, description: "Crackles and cuts out at volume 5", severity: "not_working", location: "Music room", photoIds: photos });
    expect(await itemStatus()).toBe("damaged");
    const imgs = await db.select().from(equipmentReportImages).where(eq(equipmentReportImages.reportId, id));
    expect(imgs).toHaveLength(3);
    const adminNotes = await db.select().from(notifications).where(eq(notifications.userId, admin.userId));
    expect(adminNotes.some((n) => /New issue/.test(n.title))).toBe(true);
    // Every member sees the latest status + the report (not just the reporter)
    const view = await getEquipmentStatusDetail(db, priya, ampId);
    expect(view.item.status).toBe("damaged");
    expect(view.openReports[0]!.reporterName).toBe("Rahul");
    expect(view.openReports[0]!.photos).toHaveLength(3);
    expect(JSON.stringify(view)).not.toContain("@dhwani.test"); // no emails leak
    const list = await listEquipment(db, priya, {});
    expect(list.find((i) => i.id === ampId)).toBeTruthy();
    expect((await statusCounts(db)).damaged).toBe(1);
  });

  it("minor issues are recorded without taking the item out of service", async () => {
    await reportIssue(db, rahul, { equipmentId: ampId, description: "Knob is a bit loose", severity: "minor" });
    expect(await itemStatus()).toBe("working");
  });

  it("cannot attach someone else's upload or too many photos", async () => {
    const theirs = await photo(priya);
    await expect(reportIssue(db, rahul, { equipmentId: ampId, description: "Broken jack", severity: "partial", photoIds: [theirs] })).rejects.toThrow(/couldn't be found/);
    const seven = await Promise.all(Array.from({ length: 7 }, () => photo(rahul)));
    await expect(reportIssue(db, rahul, { equipmentId: ampId, description: "Broken jack", severity: "partial", photoIds: seven })).rejects.toThrow(/at most 6/);
  });

  it("full repair workflow: repaired ≠ working until a separate verification", async () => {
    const { id } = await reportIssue(db, rahul, { equipmentId: ampId, description: "Guitar input dead", severity: "not_working" });
    await expect(updateRepairStatus(db, rahul, { reportId: id, toStatus: "in_progress", note: "I'll fix it" })).rejects.toThrow();
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "acknowledged", note: "Looking into it" });
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "in_progress", note: "Taken to the shop", photoIds: [await photo(admin, "repair")] });
    expect(await itemStatus()).toBe("under_repair");
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "waiting_parts", note: "Jack ordered" });
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "repaired", note: "Jack replaced" });
    expect(await itemStatus()).toBe("under_repair"); // NOT working yet
    await expect(updateRepairStatus(db, admin, { reportId: id, toStatus: "closed", note: "skip verify" })).rejects.toThrow(/Can't move/);
    const { working } = await verifyRepair(db, admin, { reportId: id, note: "Played through it for 10 minutes" });
    expect(working).toBe(true);
    expect(await itemStatus()).toBe("working");
    const [item] = await db.select().from(equipment).where(eq(equipment.id, ampId));
    expect(item!.lastVerifiedAt).toBeInstanceOf(Date);
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "closed", note: "Done" });

    const view = await getEquipmentStatusDetail(db, priya, ampId);
    expect(view.openReports).toHaveLength(0);
    const r = view.pastReports[0]!;
    expect(r.timeline.map((t) => t.toStatus)).toEqual(["reported", "acknowledged", "in_progress", "waiting_parts", "repaired", "verified", "closed"]);
    expect(r.timeline[2]!.photos).toHaveLength(1);
    expect(view.history.map((h) => h.toStatus)).toEqual(["working", "under_repair", "damaged"]);
    // Reporter was told about progress
    const rahulNotes = await db.select().from(notifications).where(eq(notifications.userId, rahul.userId));
    expect(rahulNotes.map((n) => n.title).join("|")).toMatch(/Repair started.*|.*verified working/);
  });

  it("failed verification sends the repair back to in-progress", async () => {
    const { id } = await reportIssue(db, rahul, { equipmentId: ampId, description: "Hum on channel 2", severity: "partial" });
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "in_progress", note: "Checking" });
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "repaired", note: "Grounding fixed" });
    const res = await verifyRepair(db, admin, { reportId: id, note: "Still hums", works: false });
    expect(res.working).toBe(false);
    expect(await itemStatus()).toBe("under_repair");
  });

  it("an item with another open fault stays out of service after one verified fix", async () => {
    const a = await reportIssue(db, rahul, { equipmentId: ampId, description: "Input dead", severity: "not_working" });
    await reportIssue(db, priya, { equipmentId: ampId, description: "Speaker torn", severity: "partial" });
    await updateRepairStatus(db, admin, { reportId: a.id, toStatus: "in_progress", note: "On it" });
    await updateRepairStatus(db, admin, { reportId: a.id, toStatus: "repaired", note: "Input fixed" });
    await verifyRepair(db, admin, { reportId: a.id, note: "Input works" });
    expect(await itemStatus()).not.toBe("working");
    await expect(setEquipmentStatus(db, admin, { equipmentId: ampId, status: "working", reason: "looks fine to me" })).rejects.toThrow(/open damage reports/);
  });

  it("history is append-only and members cannot change status", async () => {
    const { id } = await reportIssue(db, rahul, { equipmentId: ampId, description: "Broken", severity: "not_working" });
    await expect(setEquipmentStatus(db, rahul, { equipmentId: ampId, status: "working", reason: "it works now" })).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM equipment_status_history`)).rejects.toThrow();
    await expect(db.execute(sql`UPDATE equipment_repair_updates SET note = 'x'`)).rejects.toThrow();
    await expect(db.execute(sql`DELETE FROM equipment_reports WHERE id = ${id}`)).rejects.toThrow();
    expect((await db.select().from(equipmentStatusHistory)).length).toBeGreaterThan(0);
  });

  it("reports for unlisted gear can be linked or turned into an inventory item", async () => {
    const a = await reportIssue(db, rahul, { unlistedName: "Blue XLR cable", description: "Cuts out when bent", severity: "partial" });
    const b = await reportIssue(db, priya, { unlistedName: "Pedal adapter", description: "Sparks when plugged in", severity: "safety" });
    const queue = await listRepairQueue(db, admin);
    expect(queue[0]!.id).toBe(b.id); // safety first
    const { id: newItem } = await createEquipmentFromReport(db, admin, { reportId: b.id, name: "9V pedal adapter", category: "adapter" });
    expect((await db.select().from(equipment).where(eq(equipment.id, newItem)))[0]!.status).toBe("damaged");
    await linkReportToEquipment(db, admin, { reportId: a.id, equipmentId: ampId });
    expect(await itemStatus()).toBe("damaged");
    await expect(linkReportToEquipment(db, admin, { reportId: a.id, equipmentId: ampId })).rejects.toThrow(/already linked/);
  });

  it("closing a report without verification leaves the item grey, never green", async () => {
    const { id } = await reportIssue(db, rahul, { equipmentId: ampId, description: "Thought it was broken", severity: "not_working" });
    await updateRepairStatus(db, admin, { reportId: id, toStatus: "closed", note: "Was a bad cable, not the amp" });
    expect(await itemStatus()).toBe("unknown");
    await setEquipmentStatus(db, admin, { equipmentId: ampId, status: "working", reason: "Spot-checked with a new cable" });
    expect(await itemStatus()).toBe("working");
  });
});
