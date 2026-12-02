"use server";
import { db } from "@/db";
import { run } from "../action";
import {
  deletePushSubscription,
  markNotificationsRead,
  savePushSubscription,
  updatePreferences,
} from "../services/notifications";

export async function markReadAction(ids?: string[]) {
  return run((actor) => markNotificationsRead(db, actor.userId, ids), { revalidate: ["/notifications"] });
}
export async function updatePreferencesAction(input: unknown) {
  return run((actor) => updatePreferences(db, actor.userId, input), {
    limit: { name: "prefs", max: 60, windowSeconds: 300 },
  });
}
export async function savePushSubscriptionAction(input: unknown) {
  return run(
    async (actor) => {
      const r = await savePushSubscription(db, actor.userId, input);
      await updatePreferences(db, actor.userId, { push: true });
      return r;
    },
    { limit: { name: "push-sub", max: 10, windowSeconds: 600 } },
  );
}
export async function deletePushSubscriptionAction(endpoint: string) {
  return run(async (actor) => {
    await deletePushSubscription(db, actor.userId, endpoint);
    await updatePreferences(db, actor.userId, { push: false });
  });
}
