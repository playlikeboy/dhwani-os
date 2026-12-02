"use client";
/**
 * Browser-side web push helpers shared by the settings panel and the soft prompt.
 * Platform reality (be honest with members):
 *  - Chrome / Edge / Firefox (desktop + Android): supported; delivery while the browser is
 *    fully closed depends on the OS keeping the browser's push service alive.
 *  - iOS / iPadOS 16.4+: only for Dhwani installed to the Home Screen, opened from there.
 *  - Safari on macOS 13+: supported.
 */
import { deletePushSubscriptionAction, savePushSubscriptionAction, updatePreferencesAction } from "@/server/actions/notifications";

export type PushSupport = "supported" | "unsupported" | "ios-install" | "denied" | "granted" | "default";

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** What this device can do right now. */
export function pushSupport(): Exclude<PushSupport, "supported"> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return isIos() && !isStandalone() ? "ios-install" : "unsupported";
  }
  return Notification.permission as "default" | "denied" | "granted";
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  return reg;
}

/** Ask permission (must run from a user gesture), subscribe, and store on the server. */
export async function enablePush(vapidKey: string): Promise<"granted" | "denied" | "default"> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm;
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidKey) }));
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  const res = await savePushSubscriptionAction({ endpoint: json.endpoint, keys: json.keys });
  if (!res.ok) throw new Error(res.error);
  return "granted";
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await deletePushSubscriptionAction(sub.endpoint);
    await sub.unsubscribe();
  } else {
    await updatePreferencesAction({ push: false });
  }
}

/**
 * Re-sync an existing browser subscription with the server (e.g. after the browser rotated
 * it, or the server pruned it as expired). Silent; never prompts.
 */
export async function resyncPush(): Promise<void> {
  if (pushSupport() !== "granted") return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
  await savePushSubscriptionAction({ endpoint: json.endpoint, keys: json.keys }).catch(() => undefined);
}
