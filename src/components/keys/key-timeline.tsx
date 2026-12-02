"use client";
import * as React from "react";
import { motion } from "motion/react";
import { ArrowRight, ChevronDown, PencilLine } from "lucide-react";
import type { KeyMovementView, KeyStatusView } from "@/server/services/keys";
import { Avatar } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatTime, localDateOf } from "@/lib/time";
import { dayLong } from "@/components/calendar/types";
import { cn } from "@/lib/utils";
import { play } from "@/lib/sound";
import { loadOlderMovementsAction } from "@/server/actions/keys";
import { ConfirmationBadge, KeyGlyph, MOVEMENT_ICON, movementTitle } from "./key-visuals";

type Cursor = { at: string; id: string } | null;

const NODE_TONE: Record<KeyMovementView["confirmation"], string> = {
  confirmed: "bg-lime text-lime-ink border-lime",
  self_reported: "bg-surface text-ink border-line-strong",
  admin_recorded: "bg-sage/25 text-sage border-sage/60",
  awaiting: "bg-amber/20 text-amber border-amber",
  disputed: "bg-coral/20 text-coral border-coral",
  superseded: "bg-surface-2 text-ink-3 border-line",
};

/**
 * Parcel-tracking-style key movement history. Newest first, grouped by day,
 * with a live "current status" node at the head of the track.
 */
export function KeyTimeline({
  status,
  initial,
  initialCursor,
}: {
  status: KeyStatusView;
  initial: KeyMovementView[];
  initialCursor: Cursor;
}) {
  const [items, setItems] = React.useState(initial);
  const [cursor, setCursor] = React.useState<Cursor>(initialCursor);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    setItems(initial);
    setCursor(initialCursor);
  }, [initial, initialCursor]);

  const groups = React.useMemo(() => {
    const out: Array<{ day: string; label: string; items: KeyMovementView[] }> = [];
    for (const m of items) {
      const d = new Date(m.occurredAt);
      const day = localDateOf(d);
      const last = out.at(-1);
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, label: dayLong(d), items: [m] });
    }
    return out;
  }, [items]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoading(true);
    const r = await loadOlderMovementsAction(status.id, cursor);
    setLoading(false);
    if (r.ok) {
      play("cell");
      setItems((prev) => [...prev, ...r.data.items]);
      setCursor(r.data.next);
    }
  };

  const holderName = status.holder?.name;
  let index = 0;
  return (
    <div className="relative">
      <h2 className="label-mono mb-4">Key movement history</h2>
      <ol className="relative">
        {/* Head of the track: where the keys are now */}
        <li className="relative flex gap-4 pb-8">
          <Rail first />
          <span
            className={cn(
              "relative z-10 flex size-11 shrink-0 items-center justify-center rounded-full border-2",
              status.status === "missing" ? "border-coral bg-coral text-white" : status.status === "unknown" ? "border-line-strong bg-surface-2 text-ink-3" : "border-lime bg-lime text-lime-ink",
            )}
          >
            {status.status !== "unknown" ? (
              <span className={cn("absolute inset-0 animate-ping rounded-full opacity-40", status.status === "missing" ? "bg-coral" : "bg-lime")} />
            ) : null}
            <KeyGlyph className="relative size-5" />
          </span>
          <div className="min-w-0 pt-1">
            <p className="label-mono !text-[10px]">Current status</p>
            <p className="font-display text-xl font-bold leading-tight">
              {status.status === "missing"
                ? "Keys are reported missing"
                : holderName
                  ? `Keys are currently with ${holderName}`
                  : "Holder not updated"}
            </p>
          </div>
        </li>

        {groups.map((g) => (
          <React.Fragment key={g.day + g.items[0]!.id}>
            <li className="relative flex gap-4 pb-3">
              <Rail />
              <span className="relative z-10 flex w-11 shrink-0 justify-center">
                <span className="size-2.5 rounded-full bg-line-strong" />
              </span>
              <p className="-mt-1 text-[13px] font-semibold text-ink-2">{g.label}</p>
            </li>
            {g.items.map((m) => {
              const i = index++;
              return <Step key={m.id} m={m} delay={Math.min(i, 8) * 0.04} />;
            })}
          </React.Fragment>
        ))}

        {items.length === 0 ? (
          <li className="relative flex gap-4">
            <span className="w-11 shrink-0" />
            <p className="text-sm text-ink-3">No key movements recorded yet. The first “I have the keys” starts the track.</p>
          </li>
        ) : null}
      </ol>
      {cursor ? (
        <div className="mt-2 pl-[3.75rem]">
          <Button variant="outline" onClick={loadMore} loading={loading}>
            <ChevronDown /> Show older movements
          </Button>
        </div>
      ) : items.length > 0 ? (
        <p className="mt-2 pl-[3.75rem] text-xs text-ink-3">That's the start of the track.</p>
      ) : null}
    </div>
  );
}

function Rail({ first }: { first?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute bottom-0 left-[21px] w-0.5 origin-top bg-gradient-to-b from-lime/70 via-line-strong to-line",
        first ? "top-6 animate-[trackfill_0.8s_ease-out_both]" : "top-0",
      )}
    />
  );
}

function Step({ m, delay }: { m: KeyMovementView; delay: number }) {
  const Icon = m.type === "admin_correction" ? PencilLine : MOVEMENT_ICON[m.type];
  const at = new Date(m.occurredAt);
  const showPeople = m.type !== "admin_note" && m.type !== "marked_missing";
  return (
    <motion.li
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay, type: "spring", stiffness: 420, damping: 32 }}
      className="relative flex gap-4 pb-6"
    >
      <Rail />
      <span className={cn("relative z-10 flex size-11 shrink-0 items-center justify-center rounded-full border-2", m.type === "marked_missing" ? NODE_TONE.disputed : NODE_TONE[m.confirmation])}>
        <Icon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl border border-line bg-surface p-4 shadow-[0_1px_0_rgb(0_0_0/0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <p className="font-semibold leading-snug">{movementTitle(m)}</p>
          <time className="shrink-0 font-mono text-xs text-ink-3" dateTime={at.toISOString()} suppressHydrationWarning>
            {formatTime(at)}
          </time>
        </div>

        {showPeople && (m.from || m.to) ? (
          <div className="mt-3 flex items-center gap-2 text-sm">
            {m.from ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <Avatar name={m.from.name} src={m.from.image} size="xs" />
                <span className="truncate text-ink-2">{m.from.name}</span>
              </span>
            ) : null}
            {m.from ? <ArrowRight className="size-3.5 shrink-0 text-ink-3" /> : null}
            {m.to ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <Avatar name={m.to.name} src={m.to.image} size="xs" />
                <span className="truncate font-medium">{m.to.name}</span>
              </span>
            ) : (
              <span className="text-ink-3">Unknown</span>
            )}
          </div>
        ) : null}

        {m.note ? <p className="mt-2.5 rounded-xl bg-surface-2/70 px-3 py-2 text-sm text-ink-2">“{m.note}”</p> : null}
        {m.disputeReason ? (
          <p className="mt-2 rounded-xl border border-coral/30 bg-coral/10 px-3 py-2 text-sm text-ink">
            <b className="text-coral">Dispute:</b> {m.disputeReason}
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-3">
          <span className="flex items-center gap-1.5">
            <Avatar name={m.recordedBy.name} src={m.recordedBy.image} size="xs" className="!size-4 !text-[8px]" />
            Recorded by <b className="font-medium text-ink-2">{m.recordedBy.name}</b>
          </span>
          {m.type !== "admin_note" && m.type !== "marked_missing" ? (
            <ConfirmationBadge state={m.confirmation} recipientName={m.to?.name} />
          ) : null}
        </div>
      </div>
    </motion.li>
  );
}
