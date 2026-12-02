"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { BellRing, CalendarCheck2, KeyRound, Share, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enablePush, pushSupport, resyncPush } from "@/lib/push-client";
import { haptic, play } from "@/lib/sound";

/*
 * Soft, in-app ask for push permission. Rules:
 *  - never on the very first visit (counts browser sessions in localStorage);
 *  - shown from the 2nd session, or right after a meaningful moment (booking made, key
 *    handover recorded…) signalled with markMeaningfulMoment();
 *  - only when the browser could actually grant it (permission "default", push supported);
 *  - "Not now" snoozes for 14 days; the native prompt only opens from the button click.
 */

const SESSIONS = "dhwani:sessions";
const SESSION_FLAG = "dhwani:session-counted";
const MEANINGFUL = "dhwani:meaningful-moment";
const SNOOZE = "dhwani:push-prompt-snoozed-until";
const SNOOZE_DAYS = 14;

/** Call after something worth being notified about later (booking, key handover…). */
export function markMeaningfulMoment() {
  try {
    localStorage.setItem(MEANINGFUL, String(Date.now()));
    window.dispatchEvent(new Event("dhwani:meaningful"));
  } catch {
    /* storage blocked */
  }
}

function countSession(): number {
  try {
    let n = Number(localStorage.getItem(SESSIONS) || "0");
    if (!sessionStorage.getItem(SESSION_FLAG)) {
      n += 1;
      localStorage.setItem(SESSIONS, String(n));
      sessionStorage.setItem(SESSION_FLAG, "1");
    }
    return n;
  } catch {
    return 0;
  }
}

function snoozed(): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE) || "0") > Date.now();
  } catch {
    return true;
  }
}

type Variant = "ask" | "ios-install";

export function PushPrompt({ vapidKey, serverPushEnabled }: { vapidKey: string | null; serverPushEnabled: boolean }) {
  const [variant, setVariant] = React.useState<Variant | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!vapidKey) return;
    const sessions = countSession();
    const support = pushSupport();

    // Already granted on this device: quietly re-register in case the server pruned an
    // expired subscription or the browser rotated it. Never prompts.
    if (support === "granted" && serverPushEnabled) void resyncPush();

    const evaluate = () => {
      if (snoozed()) return;
      let meaningful = false;
      try {
        meaningful = Boolean(localStorage.getItem(MEANINGFUL));
      } catch {
        /* ignore */
      }
      if (sessions < 2 && !meaningful) return;
      if (support === "default") setVariant("ask");
      else if (support === "ios-install" && sessions >= 3) setVariant("ios-install");
    };
    // Let the page settle before showing anything.
    const t = window.setTimeout(evaluate, 4000);
    const onMoment = () => window.setTimeout(evaluate, 1200);
    window.addEventListener("dhwani:meaningful", onMoment);
    const onSw = (e: MessageEvent) => {
      if (e.data?.type === "push-subscription-change" && serverPushEnabled) void resyncPush();
    };
    navigator.serviceWorker?.addEventListener("message", onSw);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("dhwani:meaningful", onMoment);
      navigator.serviceWorker?.removeEventListener("message", onSw);
    };
  }, [vapidKey, serverPushEnabled]);

  const dismiss = () => {
    try {
      localStorage.setItem(SNOOZE, String(Date.now() + SNOOZE_DAYS * 86_400_000));
    } catch {
      /* ignore */
    }
    play("close");
    setVariant(null);
  };

  const turnOn = async () => {
    if (!vapidKey) return;
    setBusy(true);
    try {
      const perm = await enablePush(vapidKey);
      if (perm === "granted") {
        play("success");
        haptic([10, 40, 10]);
        toast.success("You're in the loop", { description: "We'll ping this device for keys, bookings and meetings." });
        setVariant(null);
      } else {
        // Denied or dismissed: don't nag; Settings still has the switch.
        dismiss();
        if (perm === "denied") toast("Okay — no push. You can turn it on later in Settings.");
      }
    } catch (e) {
      play("error");
      toast.error(e instanceof Error ? e.message : "Couldn’t turn on notifications");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {variant ? (
        <motion.aside
          role="dialog"
          aria-label="Turn on notifications"
          initial={{ opacity: 0, y: 40, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 380, damping: 30 }}
          className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+88px)] z-40 mx-auto max-w-md overflow-hidden rounded-3xl border border-line bg-stage p-4 text-stage-ink shadow-2xl lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0"
        >
          <button
            type="button"
            onClick={dismiss}
            className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full text-stage-ink/60 transition hover:bg-white/10 hover:text-stage-ink"
            aria-label="Not now"
          >
            <X className="size-4" />
          </button>
          <div className="flex items-start gap-3 pr-8">
            <span className="relative flex size-11 shrink-0 items-center justify-center rounded-2xl bg-lime text-lime-ink">
              <BellRing className="size-5 animate-strum" />
              <span className="absolute inset-0 animate-pulse-ring rounded-2xl bg-lime/40" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="label-mono !text-lime">stay in tune</p>
              <p className="font-display text-lg font-semibold leading-tight">
                {variant === "ask" ? "Get a ping when it matters" : "Install Dhwani for notifications"}
              </p>
            </div>
          </div>

          {variant === "ask" ? (
            <>
              <ul className="mt-3 space-y-1.5 text-sm text-stage-ink/80">
                <li className="flex items-center gap-2">
                  <KeyRound className="size-4 text-lime" /> Someone hands you the room keys
                </li>
                <li className="flex items-center gap-2">
                  <CalendarCheck2 className="size-4 text-lime" /> Your booking is approved or changed
                </li>
                <li className="flex items-center gap-2">
                  <Users className="size-4 text-lime" /> Meeting reminders and urgent club notices
                </li>
              </ul>
              <p className="mt-2.5 text-[11px] leading-relaxed text-stage-ink/55">
                No spam — you choose categories in Settings. When the app is closed, delivery depends on your phone or
                browser.
              </p>
              <div className="mt-3.5 flex gap-2">
                <Button onClick={turnOn} loading={busy} className="flex-1" data-sound="strum">
                  Turn on notifications
                </Button>
                <Button variant="ghost" onClick={dismiss} className="text-stage-ink/80 hover:bg-white/10">
                  Not now
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-3 text-sm text-stage-ink/80">
                On iPhone and iPad (iOS 16.4 or later), notifications only work for Dhwani installed on your Home Screen.
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
                Tap <Share className="inline size-4 text-lime" aria-label="Share" /> Share, then <b>Add to Home Screen</b>, and
                open Dhwani from there.
              </p>
              <Button variant="ghost" onClick={dismiss} className="mt-3 w-full text-stage-ink/80 hover:bg-white/10">
                Got it
              </Button>
            </>
          )}
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}
