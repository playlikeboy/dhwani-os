"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Popover } from "radix-ui";
import { Bell, BellOff, CheckCheck } from "lucide-react";
import { markReadAction } from "@/server/actions/notifications";
import { haptic, play } from "@/lib/sound";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { categoryIcon } from "./category-icons";

type Item = {
  id: string;
  category: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};
type Summary = { unread: number; items: Item[] };

const POLL_MS = 60_000;

/** Shared bell state so a desktop + mobile bell on the same page stay in sync. */
function useNotificationSummary() {
  const [data, setData] = React.useState<Summary | null>(null);
  const prevUnread = React.useRef<number | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const res = await fetch("/api/notifications/summary", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) return;
      const next = (await res.json()) as Summary;
      // A gentle cue when something new arrives while the app is open (not on first load).
      if (prevUnread.current !== null && next.unread > prevUnread.current && document.visibilityState === "visible") {
        play("open");
        haptic(12);
      }
      prevUnread.current = next.unread;
      setData(next);
    } catch {
      /* offline: keep last known state */
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onFocus = () => void refresh();
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    const onSw = (e: MessageEvent) => {
      if (e.data && (e.data.type === "push" || e.data.type === "notification-click")) void refresh();
    };
    const onLocal = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    navigator.serviceWorker?.addEventListener("message", onSw);
    window.addEventListener("dhwani:notifications", onLocal);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onSw);
      window.removeEventListener("dhwani:notifications", onLocal);
    };
  }, [refresh]);

  return { data, setData, refresh };
}

/** Ask every mounted bell to refetch (e.g. after marking read on /notifications). */
export function refreshNotificationBells() {
  window.dispatchEvent(new Event("dhwani:notifications"));
}

export function NotificationBell({ className }: { className?: string }) {
  const router = useRouter();
  const { data, setData, refresh } = useNotificationSummary();
  const [open, setOpen] = React.useState(false);
  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];
  const label = unread > 99 ? "99+" : String(unread);

  // Keep the app icon badge (installed PWA, where supported) in step with the bell.
  React.useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (!data) return;
    if (unread > 0) nav.setAppBadge?.(unread).catch(() => undefined);
    else nav.clearAppBadge?.().catch(() => undefined);
  }, [data, unread]);

  const markOne = async (n: Item) => {
    if (n.readAt) return;
    setData((d) =>
      d
        ? {
            unread: Math.max(0, d.unread - 1),
            items: d.items.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)),
          }
        : d,
    );
    await markReadAction([n.id]);
  };

  const markAll = async () => {
    if (unread === 0) return;
    play("success");
    haptic([8, 30, 8]);
    const now = new Date().toISOString();
    setData((d) => (d ? { unread: 0, items: d.items.map((x) => ({ ...x, readAt: x.readAt ?? now })) } : d));
    const res = await markReadAction();
    if (!res.ok) void refresh();
  };

  const openItem = async (n: Item) => {
    setOpen(false);
    void markOne(n);
    if (n.href) router.push(n.href);
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        play(o ? "open" : "close");
        if (o) void refresh();
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn(
            "relative flex size-10 items-center justify-center rounded-full text-ink-2 transition hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-lime active:scale-95",
            open && "bg-surface-2 text-ink",
            className,
          )}
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          data-sound="off"
        >
          <motion.span
            key={unread}
            initial={unread > 0 ? { rotate: -18 } : false}
            animate={{ rotate: [-18, 14, -8, 4, 0] }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="flex origin-top"
          >
            <Bell className="size-[21px]" strokeWidth={2} />
          </motion.span>
          <AnimatePresence>
            {unread > 0 ? (
              <motion.span
                key="badge"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0 }}
                transition={{ type: "spring", stiffness: 600, damping: 22 }}
                className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-coral px-1 font-mono text-[10px] font-bold leading-none text-white ring-2 ring-bg"
              >
                <motion.span key={label} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>
                  {label}
                </motion.span>
                <span className="absolute inset-0 -z-10 animate-pulse-ring rounded-full bg-coral/60" aria-hidden />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={10}
          className="z-50 flex max-h-[min(560px,calc(100dvh-90px))] w-[min(380px,calc(100vw-20px))] animate-rise flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <p className="label-mono">notifications</p>
              <p className="font-display text-lg font-semibold leading-tight">
                {unread > 0 ? `${unread} unread` : "All caught up"}
              </p>
            </div>
            <button
              type="button"
              onClick={markAll}
              disabled={unread === 0}
              className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-lime-text transition hover:bg-lime/10 disabled:opacity-40"
            >
              <CheckCheck className="size-3.5" /> Mark all read
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {data === null ? (
              <div className="space-y-2 p-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="skeleton h-14 rounded-2xl" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-ink-3">
                  <BellOff className="size-5" />
                </span>
                <p className="font-semibold">Nothing yet</p>
                <p className="text-xs text-ink-3">Key handovers, booking decisions and club news land here.</p>
              </div>
            ) : (
              <ul className="p-1.5">
                {items.map((n, i) => {
                  const meta = categoryIcon(n.category);
                  const Icon = meta.icon;
                  return (
                    <motion.li
                      key={n.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.025 }}
                    >
                      <button
                        type="button"
                        onClick={() => openItem(n)}
                        className={cn(
                          "group flex w-full items-start gap-3 rounded-2xl px-2.5 py-2.5 text-left transition hover:bg-surface-2",
                          !n.readAt && "bg-lime/[0.06]",
                        )}
                      >
                        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-sm leading-snug", n.readAt ? "text-ink-2" : "font-semibold text-ink")}>
                            {n.title}
                          </span>
                          {n.body ? <span className="mt-0.5 line-clamp-2 block text-xs text-ink-3">{n.body}</span> : null}
                          <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider text-ink-3">
                            {relativeTime(new Date(n.createdAt))}
                          </span>
                        </span>
                        {!n.readAt ? <span className="mt-2 size-2 shrink-0 rounded-full bg-coral" aria-label="Unread" /> : null}
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs">
            <Link href="/settings" onClick={() => setOpen(false)} className="text-ink-3 hover:text-ink">
              Preferences
            </Link>
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="rounded-full bg-ink px-3.5 py-1.5 font-semibold text-bg transition hover:opacity-90"
            >
              See all
            </Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
