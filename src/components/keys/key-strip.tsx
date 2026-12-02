"use client";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { KeyChip } from "@/server/services/keys";
import { Avatar } from "@/components/ui/primitives";
import { formatDay, formatTime, localDateOf } from "@/lib/time";
import { cn } from "@/lib/utils";
import { KeyGlyph, STATUS_META, StatusDot } from "./key-visuals";

export function sinceLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  const today = localDateOf(new Date()) === localDateOf(d);
  return today ? `since ${formatTime(d)}` : `since ${formatDay(d)}, ${formatTime(d)}`;
}

/** Always-visible key status in the app header. Tap → full key history. */
export function KeyStrip({ chip, className }: { chip: KeyChip; className?: string }) {
  const needsMe = chip.awaitingMine > 0;
  const awaiting = chip.latestConfirmation === "awaiting";
  const meta = STATUS_META[chip.status];
  return (
    <Link
      href={needsMe ? "/keys#confirm" : "/keys"}
      data-sound="tap"
      className={cn(
        "group flex min-w-0 items-center gap-2.5 rounded-2xl border px-3 py-1.5 text-[13px] transition-all active:scale-[0.98]",
        needsMe
          ? "border-amber/50 bg-amber/10"
          : chip.status === "missing"
            ? "border-coral/50 bg-coral/10"
            : "border-line bg-surface hover:border-line-strong",
        className,
      )}
      aria-label={`Key status: ${chip.holder ? `with ${chip.holder.name}` : meta.label}. Open key history.`}
    >
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-xl",
          chip.status === "missing" ? "bg-coral/15 text-coral" : needsMe ? "bg-amber/20 text-amber" : "bg-lime/15 text-lime-text",
        )}
      >
        <KeyGlyph className="size-[18px]" />
      </span>
      <span className="label-mono hidden !text-[9.5px] sm:inline">Keys</span>
      {needsMe ? (
        <span className="min-w-0 truncate font-semibold text-ink">Confirm you received the keys</span>
      ) : chip.holder ? (
        <span className="flex min-w-0 items-center gap-2">
          <Avatar name={chip.holder.name} src={chip.holder.image} size="xs" />
          <span className="min-w-0 truncate">
            <span className="font-semibold text-ink">{chip.isMine ? "You" : chip.holder.name}</span>
            <span className="text-ink-3" suppressHydrationWarning>
              {" "}
              · {sinceLabel(chip.holderSince)}
            </span>
          </span>
        </span>
      ) : (
        <span className={cn("min-w-0 truncate font-semibold", chip.status === "missing" ? "text-coral" : "text-ink-2")}>
          {meta.label}
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1">
        <StatusDot status={chip.status} awaiting={awaiting || needsMe} />
        {awaiting && !needsMe ? <span className="hidden text-[11px] font-medium text-amber lg:inline">unconfirmed</span> : null}
        <ChevronRight className="size-4 text-ink-3 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
