"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import {
  Bell,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  Guitar,
  Megaphone,
  PartyPopper,
  ShieldCheck,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markReadAction } from "@/server/actions/notifications";
import { play } from "@/lib/sound";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export type NotificationView = {
  id: string;
  category: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

const ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  booking: { icon: CalendarDays, tone: "bg-lime/20 text-lime-text" },
  reminder: { icon: CalendarClock, tone: "bg-amber/15 text-amber" },
  band: { icon: Guitar, tone: "bg-sage/20 text-sage" },
  event: { icon: PartyPopper, tone: "bg-coral/15 text-coral" },
  announcement: { icon: Megaphone, tone: "bg-coral/15 text-coral" },
  membership: { icon: UserCheck, tone: "bg-lime/20 text-lime-text" },
  admin: { icon: ShieldCheck, tone: "bg-surface-3 text-ink" },
};

function groupOf(iso: string, now: Date): "Today" | "This week" | "Earlier" {
  const d = new Date(iso);
  const ist = (x: Date) => new Date(x.getTime() + 330 * 60000).toISOString().slice(0, 10);
  if (ist(d) === ist(now)) return "Today";
  if (now.getTime() - d.getTime() < 7 * 86_400_000) return "This week";
  return "Earlier";
}

export function NotificationList({ items }: { items: NotificationView[] }) {
  const router = useRouter();
  const [list, setList] = React.useState(items);
  React.useEffect(() => setList(items), [items]);
  const unread = list.filter((n) => !n.readAt).length;
  const now = React.useMemo(() => new Date(), []);

  const markAll = async () => {
    const prev = list;
    setList((l) => l.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
    const res = await markReadAction();
    if (!res.ok) {
      setList(prev);
      toast.error(res.error);
      return;
    }
    play("success");
    router.refresh();
  };

  const open = async (n: NotificationView) => {
    if (!n.readAt) {
      setList((l) => l.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
      void markReadAction([n.id]);
    }
    if (n.href) router.push(n.href);
    else router.refresh();
  };

  const groups = (["Today", "This week", "Earlier"] as const)
    .map((g) => ({ g, rows: list.filter((n) => groupOf(n.createdAt, now) === g) }))
    .filter((x) => x.rows.length > 0);

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          {unread > 0 ? (
            <>
              <b className="text-ink">{unread}</b> unread
            </>
          ) : (
            "You’re all caught up"
          )}
        </p>
        {unread > 0 ? (
          <Button variant="secondary" size="sm" onClick={markAll}>
            <CheckCheck /> Mark all read
          </Button>
        ) : null}
      </div>
      <div className="space-y-7">
        {groups.map(({ g, rows }) => (
          <section key={g}>
            <p className="label-mono mb-2">// {g}</p>
            <ul className="overflow-hidden rounded-[1.25rem] border border-line bg-surface">
              <AnimatePresence initial={false}>
                {rows.map((n, i) => {
                  const meta = ICONS[n.category] ?? { icon: Bell, tone: "bg-surface-3 text-ink-2" };
                  const Icon = meta.icon;
                  return (
                    <motion.li
                      key={n.id}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i * 0.03, 0.3) }}
                      className={cn(i > 0 && "border-t border-line")}
                    >
                      <button
                        type="button"
                        onClick={() => open(n)}
                        className={cn(
                          "flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2",
                          !n.readAt && "bg-lime/[0.04]",
                        )}
                      >
                        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl", meta.tone)}>
                          <Icon className="size-[18px]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-[15px] leading-snug", n.readAt ? "text-ink-2" : "font-semibold text-ink")}>
                            {n.title}
                          </span>
                          {n.body ? <span className="mt-0.5 line-clamp-2 block text-sm text-ink-3">{n.body}</span> : null}
                          <span className="mt-1 block text-xs text-ink-3">{relativeTime(new Date(n.createdAt), now)}</span>
                        </span>
                        {!n.readAt ? (
                          <span className="relative mt-2 flex size-2.5 shrink-0" aria-label="Unread">
                            <span className="absolute inset-0 animate-ping rounded-full bg-lime opacity-60" />
                            <span className="relative size-2.5 rounded-full bg-lime" />
                          </span>
                        ) : null}
                      </button>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
