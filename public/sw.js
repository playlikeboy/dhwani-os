/* Dhwani OS service worker.
 * - Precaches the app shell + offline page.
 * - Static assets: cache-first. Pages: network-first, falling back to cache, then /offline.
 * - Never caches API calls, auth, or server actions (POST) — booking always needs the server.
 */
const VERSION = "dhwani-v2";
const SHELL = ["/offline", "/logo.png", "/icons/icon-192.png", "/icons/icon-512.png", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || req.headers.get("RSC") || req.headers.get("Next-Action")) return;

  if (url.pathname.startsWith("/_next/static/") || /\.(png|jpg|svg|webp|woff2?|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/offline"))),
    );
  }
});

/** Only ever open pages of this app from a notification. */
function safeUrl(raw) {
  try {
    const u = new URL(raw || "/notifications", self.location.origin);
    return u.origin === self.location.origin ? u.href : new URL("/notifications", self.location.origin).href;
  } catch {
    return new URL("/notifications", self.location.origin).href;
  }
}

async function tellClients(message) {
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const w of wins) w.postMessage(message);
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Dhwani", body: event.data ? event.data.text() : "" };
  }
  const url = safeUrl(data.url);
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Dhwani", {
        body: data.body || "",
        icon: "/icons/icon-192.png",
        badge: "/icons/maskable-192.png",
        // One notification per item: a re-sent push replaces instead of stacking.
        tag: data.tag || undefined,
        renotify: Boolean(data.tag),
        timestamp: Date.now(),
        data: { url },
        vibrate: [40, 30, 40],
      }),
      // Open tabs refresh their bell immediately.
      tellClients({ type: "push", url }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Prefer a tab already on this exact page, then any app tab, then a new window.
      const exact = wins.find((w) => w.url === url);
      if (exact && "focus" in exact) {
        await exact.focus();
      } else {
        const any = wins.find((w) => new URL(w.url).origin === self.location.origin);
        if (any && "navigate" in any) {
          try {
            const nav = await any.navigate(url);
            await (nav || any).focus();
          } catch {
            await self.clients.openWindow(url);
          }
        } else {
          await self.clients.openWindow(url);
        }
      }
      await tellClients({ type: "notification-click", url });
    })(),
  );
});

/*
 * The browser rotated or expired the subscription. We can't call server actions from the
 * worker, so open tabs re-sync on next load (PushPrompt → resyncPush); the server prunes
 * the dead endpoint on its next 404/410.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(tellClients({ type: "push-subscription-change" }));
});
