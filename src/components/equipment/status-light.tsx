import { cn } from "@/lib/utils";
import { STATUS_META, type GearStatus } from "./status";

/** LED-style status light. Damaged pulses so it reads at a glance. */
export function StatusLight({ status, size = "md", className }: { status: GearStatus; size?: "sm" | "md" | "lg"; className?: string }) {
  const m = STATUS_META[status];
  const s = size === "sm" ? "size-2" : size === "lg" ? "size-4" : "size-2.5";
  return (
    <span className={cn("relative inline-flex shrink-0", s, className)} aria-hidden>
      {status === "damaged" || status === "under_repair" ? (
        <span className={cn("absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping", m.dot)} />
      ) : null}
      <span className={cn("relative inline-flex size-full rounded-full shadow-[0_0_10px_currentColor]", m.dot, m.text)} />
    </span>
  );
}

export function StatusPill({ status, className }: { status: GearStatus; className?: string }) {
  const m = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold ring-1",
        m.ring,
        m.text,
        className,
      )}
    >
      <StatusLight status={status} size="sm" />
      {m.label}
    </span>
  );
}
