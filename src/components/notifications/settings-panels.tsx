"use client";
import * as React from "react";
import { useTheme } from "next-themes";
import { BellRing, Monitor, Moon, Music2, Sun, Vibrate } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented, SwitchRow } from "@/components/ui/form";
import { Equalizer } from "@/components/music/art";
import {
  deletePushSubscriptionAction,
  savePushSubscriptionAction,
  updatePreferencesAction,
} from "@/server/actions/notifications";
import { updatePrivacyAction } from "@/server/actions/profile";
import { hapticsEnabled, haptic, play, setHapticsEnabled, setSoundEnabled, soundEnabled } from "@/lib/sound";

type Prefs = { bookings: boolean; bands: boolean; events: boolean; announcements: boolean; reminders: boolean; push: boolean; email: boolean };

const CATEGORY_ROWS: Array<{ key: keyof Prefs; label: string; description: string }> = [
  { key: "bookings", label: "Bookings", description: "Approvals, cancellations and changes to your sessions" },
  { key: "reminders", label: "Session reminders", description: "A nudge before your booked slot starts" },
  { key: "bands", label: "Bands", description: "Invites, join requests and band updates" },
  { key: "events", label: "Events", description: "New gigs, jams and workshops" },
  { key: "announcements", label: "Announcements", description: "Club-wide and band notices" },
];

export function NotificationPrefsPanel({ initial }: { initial: Prefs }) {
  const [prefs, setPrefs] = React.useState(initial);
  const set = async (key: keyof Prefs, value: boolean) => {
    const prev = prefs;
    setPrefs({ ...prefs, [key]: value });
    const res = await updatePreferencesAction({ [key]: value });
    if (!res.ok) {
      setPrefs(prev);
      play("error");
      toast.error(res.error);
    }
  };
  return (
    <div className="divide-y divide-line">
      {CATEGORY_ROWS.map((r) => (
        <SwitchRow key={r.key} label={r.label} description={r.description} checked={prefs[r.key]} onCheckedChange={(v) => set(r.key, v)} />
      ))}
      <p className="pt-3 text-xs text-ink-3">Membership decisions and admin notices are always delivered.</p>
    </div>
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function PushPanel({ vapidKey, subscribed }: { vapidKey: string | null; subscribed: boolean }) {
  const [state, setState] = React.useState<"checking" | "unsupported" | "ios-install" | "denied" | "ready">("checking");
  const [on, setOn] = React.useState(subscribed);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState(ios && !standalone ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    setState("ready");
  }, []);

  const enable = async () => {
    if (!vapidKey) return;
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "denied" : "ready");
        toast.error("Notifications permission wasn’t granted.");
        return;
      }
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidKey) }));
      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      const res = await savePushSubscriptionAction({ endpoint: json.endpoint, keys: json.keys });
      if (!res.ok) throw new Error(res.error);
      setOn(true);
      play("success");
      haptic([10, 40, 10]);
      toast.success("Push notifications on for this device");
    } catch (e) {
      play("error");
      toast.error(e instanceof Error ? e.message : "Couldn’t enable push notifications");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await deletePushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe();
      } else {
        await updatePreferencesAction({ push: false });
      }
      setOn(false);
      toast.success("Push notifications off for this device");
    } finally {
      setBusy(false);
    }
  };

  let message: string | null = null;
  if (!vapidKey) message = "Push isn’t configured on this server yet (VAPID keys missing). In-app notifications still work.";
  else if (state === "unsupported") message = "This browser doesn’t support push notifications.";
  else if (state === "ios-install") message = "On iPhone, install Dhwani to your Home Screen first (Share → Add to Home Screen), then enable push here.";
  else if (state === "denied") message = "Notifications are blocked for this site. Allow them in your browser settings, then come back.";

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-lime/15 text-lime-text">
          <BellRing className="size-5" />
        </span>
        <div>
          <p className="text-sm font-semibold">Push notifications {on ? <span className="text-lime-text">· on</span> : null}</p>
          <p className="text-xs text-ink-3">{message ?? "Get reminders and invites on this device even when Dhwani is closed."}</p>
        </div>
      </div>
      {!message ? (
        on ? (
          <Button variant="outline" onClick={disable} loading={busy}>
            Turn off
          </Button>
        ) : (
          <Button onClick={enable} loading={busy || state === "checking"} data-sound="off">
            Enable push
          </Button>
        )
      ) : null}
    </div>
  );
}

export function SoundPanel() {
  const [sound, setSound] = React.useState(true);
  const [haptics, setHaptics] = React.useState(true);
  React.useEffect(() => {
    setSound(soundEnabled());
    setHaptics(hapticsEnabled());
  }, []);
  return (
    <div className="divide-y divide-line">
      <SwitchRow
        label="Sound effects"
        description="Every tap plays a note from a pentatonic scale — your navigation becomes a melody."
        checked={sound}
        onCheckedChange={(v) => {
          setSoundEnabled(v);
          setSound(v);
          if (v) play("success");
        }}
      />
      <SwitchRow
        label="Haptics"
        description="Tiny vibrations on supported phones."
        checked={haptics}
        onCheckedChange={(v) => {
          setHapticsEnabled(v);
          setHaptics(v);
          if (v) haptic([12, 30, 12]);
        }}
      />
      <div className="flex flex-wrap gap-2 pt-3">
        <Button variant="secondary" size="sm" data-sound="strum" disabled={!sound}>
          <Music2 /> Strum
        </Button>
        <Button variant="secondary" size="sm" data-sound="book" disabled={!sound}>
          <Equalizer bars={3} className="h-3" /> Booking chord
        </Button>
        <Button variant="secondary" size="sm" data-sound="success" disabled={!sound}>
          Success
        </Button>
        <Button variant="secondary" size="sm" data-sound="off" onClick={() => haptic([20, 40, 20, 40, 60])} disabled={!haptics}>
          <Vibrate /> Buzz
        </Button>
      </div>
    </div>
  );
}

export function ThemePanel() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-semibold">Appearance</p>
        <p className="text-xs text-ink-3">Studio-at-night or daylight session.</p>
      </div>
      <Segmented
        aria-label="Theme"
        value={(mounted ? theme : "dark") as "light" | "dark" | "system"}
        onChange={(v) => setTheme(v)}
        options={[
          { value: "light", label: <Sun className="size-4" aria-label="Light" /> },
          { value: "dark", label: <Moon className="size-4" aria-label="Dark" /> },
          { value: "system", label: <Monitor className="size-4" aria-label="System" /> },
        ]}
      />
    </div>
  );
}

export function PrivacyPanel({ initial }: { initial: { visibility: "members" | "admins"; showUpcomingSessions: boolean } }) {
  const [v, setV] = React.useState(initial);
  const save = async (next: typeof v) => {
    const prev = v;
    setV(next);
    const res = await updatePrivacyAction(next);
    if (!res.ok) {
      setV(prev);
      play("error");
      toast.error(res.error);
    }
  };
  return (
    <div className="divide-y divide-line">
      <SwitchRow
        label="Show me in the musician directory"
        description="Off = only club admins can see your profile."
        checked={v.visibility === "members"}
        onCheckedChange={(on) => save({ ...v, visibility: on ? "members" : "admins" })}
      />
      <SwitchRow
        label="Show my upcoming sessions"
        description="Let other members see when you’ve booked the room."
        checked={v.showUpcomingSessions}
        onCheckedChange={(on) => save({ ...v, showUpcomingSessions: on })}
      />
    </div>
  );
}
