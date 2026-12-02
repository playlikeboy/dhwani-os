import { AlertTriangle, ArrowRightLeft, BadgeCheck, CircleHelp, Hand, KeyRound, NotebookPen, PackageSearch, ShieldCheck, Wrench } from "lucide-react";
import type { ConfirmationState, KeyMovementView } from "@/server/services/keys";
import { Badge, type BadgeTone } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type KeyStatus = "with_member" | "unknown" | "missing";

/** Animated key glyph: the ring swings gently, like keys on a hook. */
export function KeyGlyph({ className, swing = true }: { className?: string; swing?: boolean }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("size-6", className)} aria-hidden fill="none">
      <g className={swing ? "origin-[24px_8px] animate-[keyswing_3.2s_ease-in-out_infinite]" : undefined}>
        <circle cx="24" cy="8" r="4.5" stroke="currentColor" strokeWidth="2.5" />
        <circle cx="24" cy="21" r="8" stroke="currentColor" strokeWidth="3" />
        <circle cx="24" cy="21" r="2.6" fill="currentColor" />
        <path d="M24 29v15M24 37h5M24 42h4" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export const STATUS_META: Record<KeyStatus, { label: string; tone: BadgeTone; dot: string; ring: string }> = {
  with_member: { label: "With member", tone: "lime", dot: "bg-lime", ring: "ring-lime/30" },
  unknown: { label: "Holder not updated", tone: "neutral", dot: "bg-ink-3", ring: "ring-line-strong" },
  missing: { label: "Reported missing", tone: "coral", dot: "bg-coral", ring: "ring-coral/40" },
};

export function StatusDot({ status, awaiting, className }: { status: KeyStatus; awaiting?: boolean; className?: string }) {
  const color = awaiting ? "bg-amber" : STATUS_META[status].dot;
  return (
    <span className={cn("relative inline-flex size-2.5", className)} aria-hidden>
      {status !== "unknown" ? <span className={cn("absolute inset-0 animate-ping rounded-full opacity-60", color)} /> : null}
      <span className={cn("relative inline-flex size-2.5 rounded-full", color)} />
    </span>
  );
}

export const CONFIRMATION_META: Record<ConfirmationState, { label: string; tone: BadgeTone }> = {
  self_reported: { label: "Self-reported", tone: "neutral" },
  awaiting: { label: "Awaiting confirmation", tone: "amber" },
  confirmed: { label: "Confirmed by recipient", tone: "lime" },
  disputed: { label: "Disputed", tone: "coral" },
  superseded: { label: "Not confirmed · moved on", tone: "outline" },
  admin_recorded: { label: "Recorded by admin", tone: "sage" },
};

export function ConfirmationBadge({ state, recipientName, className }: { state: ConfirmationState; recipientName?: string; className?: string }) {
  const m = CONFIRMATION_META[state];
  const label = state === "confirmed" && recipientName ? `Confirmed by ${recipientName}` : m.label;
  return (
    <Badge tone={m.tone} dot={state === "awaiting"} className={className}>
      {state === "confirmed" ? <BadgeCheck className="size-3.5" /> : null}
      {label}
    </Badge>
  );
}

export function movementTitle(m: Pick<KeyMovementView, "type" | "from" | "to">): string {
  const to = m.to?.name ?? "someone";
  switch (m.type) {
    case "self_assigned":
      return m.from ? `${to} took the keys from ${m.from.name}` : `Keys assigned to ${to}`;
    case "handover":
      return m.from ? `Handed over from ${m.from.name} to ${to}` : `Keys handed to ${to}`;
    case "offline_handover":
      return m.from ? `Offline handover: ${m.from.name} → ${to}` : `Offline handover to ${to}`;
    case "admin_correction":
      return m.to ? `Record corrected: keys are with ${to}` : "Record corrected: holder unknown";
    case "marked_missing":
      return "Keys reported missing";
    case "recovered":
      return m.to ? `Keys recovered · now with ${to}` : "Keys recovered";
    case "admin_note":
      return "Admin note";
  }
}

export const MOVEMENT_ICON = {
  self_assigned: Hand,
  handover: ArrowRightLeft,
  offline_handover: ShieldCheck,
  admin_correction: Wrench,
  marked_missing: AlertTriangle,
  recovered: PackageSearch,
  admin_note: NotebookPen,
} as const;

export { KeyRound, CircleHelp };
