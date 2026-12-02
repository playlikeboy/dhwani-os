"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  adminAddKeyNote,
  adminCorrectHolder,
  adminMarkMissing,
  adminMarkRecovered,
  adminOfflineHandover,
  claimKeys,
  confirmHandover,
  createClubKey,
  disputeHandover,
  listMovements,
  resolveKeyDispute,
  transferKeys,
} from "../services/keys";
import { assertActiveMember } from "../actor";

const RV = ["/keys", "/dashboard", "/admin/keys"];
const LIMIT = { name: "keys", max: 20, windowSeconds: 300 };

export async function claimKeysAction(input: unknown) {
  return run((actor) => claimKeys(db, actor, input), { revalidate: RV, limit: LIMIT, message: "Recorded — the keys are with you." });
}
export async function transferKeysAction(input: unknown) {
  return run((actor) => transferKeys(db, actor, input), { revalidate: RV, limit: LIMIT, message: "Handover recorded. We've asked them to confirm." });
}
export async function confirmHandoverAction(input: unknown) {
  return run((actor) => confirmHandover(db, actor, input), { revalidate: RV, message: "Confirmed — thanks!" });
}
export async function disputeHandoverAction(input: unknown) {
  return run((actor) => disputeHandover(db, actor, input), { revalidate: RV, message: "Dispute sent to the key managers." });
}
export async function loadOlderMovementsAction(keyId: string, before: { at: string; id: string }) {
  return run(async (actor) => {
    assertActiveMember(actor);
    const page = await listMovements(db, keyId, { limit: 15, before: { at: new Date(before.at), id: before.id } });
    return {
      items: page.items,
      next: page.next ? { at: page.next.at.toISOString(), id: page.next.id } : null,
    };
  });
}

/* admin */
export async function adminCorrectHolderAction(input: unknown) {
  return run((actor) => adminCorrectHolder(db, actor, input), { revalidate: RV, message: "Correction recorded." });
}
export async function adminOfflineHandoverAction(input: unknown) {
  return run((actor) => adminOfflineHandover(db, actor, input), { revalidate: RV, message: "Offline handover recorded." });
}
export async function adminMarkMissingAction(input: unknown) {
  return run((actor) => adminMarkMissing(db, actor, input), { revalidate: RV, message: "Keys marked missing. Members alerted." });
}
export async function adminMarkRecoveredAction(input: unknown) {
  return run((actor) => adminMarkRecovered(db, actor, input), { revalidate: RV, message: "Keys marked recovered." });
}
export async function adminAddKeyNoteAction(input: unknown) {
  return run((actor) => adminAddKeyNote(db, actor, input), { revalidate: RV, message: "Note added to the timeline." });
}
export async function resolveKeyDisputeAction(input: unknown) {
  return run((actor) => resolveKeyDispute(db, actor, input), { revalidate: RV, message: "Dispute resolved." });
}
export async function createClubKeyAction(input: unknown) {
  return run((actor) => createClubKey(db, actor, input), { revalidate: RV, message: "Key set added." });
}
