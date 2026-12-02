"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  addMaintenanceRecord,
  cancelEquipmentRequest,
  createEquipment,
  decideEquipmentRequest,
  markIssued,
  markReturned,
  requestEquipment,
  retireEquipment,
  updateEquipment,
} from "../services/equipment";
import {
  createEquipmentFromReport,
  linkReportToEquipment,
  reportIssue,
  setEquipmentImage,
  setEquipmentStatus,
  updateRepairStatus,
  verifyRepair,
} from "../services/equipment-reports";

const PATHS = ["/equipment", "/admin/equipment"];

export async function requestEquipmentAction(input: unknown) {
  return run((actor) => requestEquipment(db, actor, input), {
    revalidate: PATHS,
    message: "Request sent to the gear team",
    limit: { name: "gear-request", max: 15, windowSeconds: 600 },
  });
}
export async function cancelEquipmentRequestAction(id: string) {
  return run((actor) => cancelEquipmentRequest(db, actor, id), { revalidate: PATHS, message: "Request cancelled" });
}
export async function createEquipmentAction(input: unknown) {
  return run((actor) => createEquipment(db, actor, input), { revalidate: PATHS, message: "Added to inventory" });
}
export async function updateEquipmentAction(input: unknown) {
  return run((actor) => updateEquipment(db, actor, input), { revalidate: PATHS, message: "Saved" });
}
export async function retireEquipmentAction(id: string, restore = false) {
  return run((actor) => retireEquipment(db, actor, id, restore), {
    revalidate: PATHS,
    message: restore ? "Back in circulation" : "Retired",
  });
}
export async function addMaintenanceAction(input: unknown) {
  return run((actor) => addMaintenanceRecord(db, actor, input), { revalidate: PATHS, message: "Maintenance logged" });
}
export async function decideEquipmentRequestAction(requestId: string, decision: "approve" | "reject") {
  return run((actor) => decideEquipmentRequest(db, actor, { requestId, decision }), { revalidate: PATHS });
}
export async function markIssuedAction(id: string) {
  return run((actor) => markIssued(db, actor, id), { revalidate: PATHS, message: "Marked as issued" });
}
export async function markReturnedAction(id: string) {
  return run((actor) => markReturned(db, actor, id), { revalidate: PATHS, message: "Returned" });
}

/* ───────────── Issue reports & repairs ───────────── */

const REPORT_PATHS = [...PATHS, "/equipment/[id]"];

export async function reportIssueAction(input: unknown) {
  return run((actor) => reportIssue(db, actor, input), {
    revalidate: REPORT_PATHS,
    message: "Thanks — the repair team has been notified",
    limit: { name: "gear-report", max: 10, windowSeconds: 600 },
  });
}
export async function updateRepairStatusAction(input: unknown) {
  return run((actor) => updateRepairStatus(db, actor, input), { revalidate: REPORT_PATHS, message: "Repair updated" });
}
export async function verifyRepairAction(input: unknown) {
  return run((actor) => verifyRepair(db, actor, input), { revalidate: REPORT_PATHS });
}
export async function linkReportAction(input: unknown) {
  return run((actor) => linkReportToEquipment(db, actor, input), { revalidate: REPORT_PATHS, message: "Report linked" });
}
export async function createEquipmentFromReportAction(input: unknown) {
  return run((actor) => createEquipmentFromReport(db, actor, input), { revalidate: REPORT_PATHS, message: "Added to inventory and linked" });
}
export async function setEquipmentStatusAction(input: unknown) {
  return run((actor) => setEquipmentStatus(db, actor, input), { revalidate: REPORT_PATHS, message: "Status updated" });
}
export async function setEquipmentImageAction(input: unknown) {
  return run((actor) => setEquipmentImage(db, actor, input), { revalidate: REPORT_PATHS, message: "Photo saved" });
}
