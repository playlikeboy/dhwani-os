"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, Megaphone, Siren, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/events/use-action";
import { acknowledgeAnnouncementAction } from "@/server/actions/announcements";
import { cn } from "@/lib/utils";

export type BannerItem = {
  id: string;
  title: string;
  body: string;
  priority: "important" | "urgent";
  requiresAck: boolean;
  acknowledged: boolean;
  authorName: string;
  when: string;
};

const DISMISS_KEY = "dhwani:dismissed-announcements";

function readDismissed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function ImportantAnnouncementBannerClient({ items }: { items: BannerItem[] }) {
  const { exec, pending } = useAction();
  const [dismissed, setDismissed] = React.useState<Set<string> | null>(null);
  React.useEffect(() => setDismissed(readDismissed()), []);
  const dismiss = (id: string) => {
    const next = new Set(dismissed ?? []);
    next.add(id);
    // keep the list short: only ids still live matter
    const live = new Set(items.map((i) => i.id));
    localStorage.setItem(DISMISS_KEY, JSON.stringify([...next].filter((x) => live.has(x))));
    setDismissed(next);
  };
  // Ack-required notices stay until acknowledged; others can be dismissed on this device.
  const visible = items.filter((i) => (i.requiresAck ? !i.acknowledged : !(dismissed?.has(i.id) ?? false)));
  if (visible.length === 0) return null;

  return (
    <section aria-label="Important announcements" className="space-y-3">
      <AnimatePresence initial={false}>
        {visible.map((a) => {
          const urgent = a.priority === "urgent";
          return (
            <motion.article
              key={a.id}
              layout
              initial={{ opacity: 0, y: -8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, height: 0, marginTop: 0, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 380, damping: 30 }}
              className={cn(
                "relative overflow-hidden rounded-3xl p-4 pr-12 ring-1 sm:p-5 sm:pr-14",
                urgent ? "bg-coral/12 ring-coral/40" : "bg-amber/10 ring-amber/35",
              )}
              role={urgent ? "alert" : "status"}
            >
              <span
                aria-hidden
                className={cn("absolute inset-y-0 left-0 w-1.5", urgent ? "bg-coral" : "bg-amber")}
              />
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "relative flex size-10 shrink-0 items-center justify-center rounded-2xl",
                    urgent ? "bg-coral text-coral-ink" : "bg-amber text-[#1a1203]",
                  )}
                >
                  {urgent ? (
                    <span aria-hidden className="absolute inset-0 rounded-2xl bg-coral opacity-60 motion-safe:animate-pulse-ring" />
                  ) : null}
                  {urgent ? <Siren className="relative size-5" /> : <Megaphone className="relative size-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("label-mono", urgent ? "text-coral" : "text-amber")}>
                    // {urgent ? "urgent" : "important"} · {a.authorName} · {a.when}
                  </p>
                  <h2 className="mt-1 text-lg font-semibold leading-snug">{a.title}</h2>
                  <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {a.requiresAck ? (
                      <Button
                        size="sm"
                        variant={urgent ? "coral" : "ink"}
                        loading={pending === a.id}
                        onClick={() => exec(a.id, () => acknowledgeAnnouncementAction(a.id), { sound: "success" })}
                      >
                        <Check /> Got it
                      </Button>
                    ) : null}
                    <Link href={`/announcements#a-${a.id}`} className="inline-flex items-center gap-0.5 text-sm font-medium text-ink-2 hover:text-ink">
                      Read more <ChevronRight className="size-4" />
                    </Link>
                  </div>
                </div>
              </div>
              {!a.requiresAck ? (
                <button
                  type="button"
                  aria-label="Dismiss"
                  onClick={() => dismiss(a.id)}
                  className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </motion.article>
          );
        })}
      </AnimatePresence>
    </section>
  );
}
