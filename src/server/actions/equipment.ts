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
