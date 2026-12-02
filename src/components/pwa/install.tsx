"use client";
import * as React from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { DhwaniLogo, Equalizer } from "@/components/music/art";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "dhwani:install-dismissed";

function useInstall() {
  const [deferred, setDeferred] = React.useState<BIPEvent | null>(null);
  const [installed, setInstalled] = React.useState(false);
  const [ios, setIos] = React.useState(false);
  React.useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent));
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BIPEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
      play("success");
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  const install = async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);
    return outcome === "accepted";
  };
  return { canPrompt: Boolean(deferred), installed, ios, install };
}

function IosSteps() {
  return (
    <ol className="space-y-3 text-sm">
      <li className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-surface-2">
          <Share className="size-4" />
        </span>
        Tap <b>Share</b> in Safari’s toolbar
      </li>
      <li className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-surface-2">
          <SquarePlus className="size-4" />
        </span>
        Choose <b>Add to Home Screen</b>
      </li>
      <li className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-lime text-lime-ink">
          <DhwaniLogo size={20} />
        </span>
        Open Dhwani from your home screen
      </li>
    </ol>
  );
}

/** Button for settings / sidebar: always available unless already installed. */
export function InstallButton({ className, variant = "outline" }: { className?: string; variant?: "outline" | "primary" }) {
  const { canPrompt, installed, ios, install } = useInstall();
  const [help, setHelp] = React.useState(false);
  if (installed) return null;
  return (
    <>
      <Button
        variant={variant}
        className={className}
        onClick={async () => {
          if (canPrompt) await install();
          else setHelp(true);
        }}
      >
        <Download /> Install app
      </Button>
      <Modal open={help} onOpenChange={setHelp} title="Install Dhwani" description="Get the full-screen app with one tap from your home screen.">
        {ios ? (
          <IosSteps />
        ) : (
          <p className="text-sm text-ink-2">
            Open your browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>. On desktop Chrome or
            Edge, use the install icon in the address bar.
          </p>
        )}
      </Modal>
    </>
  );
}

/** Floating card shown to members after a short delay; dismissible for 14 days. */
export function InstallBanner() {
  const { canPrompt, installed, ios, install } = useInstall();
  const [visible, setVisible] = React.useState(false);
  const [iosHelp, setIosHelp] = React.useState(false);
  React.useEffect(() => {
    if (installed) return;
    const dismissed = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    if (Date.now() - dismissed < 14 * 86_400_000) return;
    const t = setTimeout(() => setVisible(canPrompt || ios), 2500);
    return () => clearTimeout(t);
  }, [canPrompt, ios, installed]);
  if (!visible || installed) return null;
  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  };
  return (
    <>
      <div
        role="dialog"
        aria-label="Install Dhwani"
        className={cn(
          "fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 animate-rise md:inset-x-auto md:bottom-6 md:right-6 md:w-[22rem]",
        )}
      >
        <div className="grain relative overflow-hidden rounded-3xl border border-lime/20 bg-stage p-4 text-stage-ink shadow-2xl">
          <button
            onClick={dismiss}
            aria-label="Not now"
            className="absolute right-3 top-3 rounded-full p-1 text-stage-ink/60 hover:text-stage-ink"
            data-sound="close"
          >
            <X className="size-4" />
          </button>
          <div className="flex items-center gap-3">
            <div className="relative">
              <DhwaniLogo size={52} />
              <span className="absolute -bottom-1 -right-1 rounded-full bg-lime px-1.5 py-0.5 text-lime-ink">
                <Equalizer bars={3} className="h-2.5" />
              </span>
            </div>
            <div className="min-w-0 pr-6">
              <p className="font-display text-lg font-semibold leading-tight">Put Dhwani on your home screen</p>
              <p className="text-xs text-stage-ink/60">Full-screen, instant, with booking reminders.</p>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <Button
              className="flex-1"
              data-sound="strum"
              onClick={async () => {
                if (canPrompt) {
                  const ok = await install();
                  if (ok) setVisible(false);
                } else setIosHelp(true);
              }}
            >
              <Download /> Install
            </Button>
            <Button variant="ghost" className="text-stage-ink/70 hover:bg-white/10 hover:text-stage-ink" onClick={dismiss}>
              Later
            </Button>
          </div>
        </div>
      </div>
      <Modal open={iosHelp} onOpenChange={setIosHelp} title="Add to Home Screen">
        <IosSteps />
      </Modal>
    </>
  );
}
