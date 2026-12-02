"use client";
import * as React from "react";
import { Check, Star } from "lucide-react";
import { toast } from "sonner";
import { rsvpAction } from "@/server/actions/events";
import { play, haptic } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";

type Rsvp = "going" | "interested" | null;

/**
 * Optimistic RSVP toggle. Tapping the active option again cancels it.
 */
export function RsvpButtons({
  eventId,
  initial,
  disabled,
  full,
  size = "md",
  className,
}: {
  eventId: string;
  initial: Rsvp;
  disabled?: boolean;
  full?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = React.useState<Rsvp>(initial);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setValue(initial), [initial]);

  const choose = async (next: "going" | "interested") => {
    if (busy) return;
    const target = value === next ? "cancelled" : next;
    const prev = value;
    setValue(target === "cancelled" ? null : target);
    setBusy(true);
    if (target === "going") {
      play("success");
      haptic([10, 30, 10]);
    }
    const res = await rsvpAction({ eventId, status: target });
    setBusy(false);
    if (!res.ok) {
      setValue(prev);
      play("error");
      toast.error(res.error);
      return;
    }
    if (target === "going") toast.success("You’re on the list. See you there!");
    router.refresh();
  };

  const base =
    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full font-semibold transition-all duration-200 active:scale-95 disabled:opacity-50";
  const h = size === "sm" ? "h-9 px-3 text-[13px]" : "h-11 px-4 text-sm";
  return (
    <div className={cn("flex gap-2", className)} role="group" aria-label="RSVP">
      <button
        type="button"
        aria-pressed={value === "going"}
        disabled={disabled || (full && value !== "going")}
        onClick={() => choose("going")}
        data-sound="off"
        className={cn(
          base,
          h,
          value === "going"
            ? "bg-lime text-lime-ink shadow-[0_8px_24px_-10px_var(--lime)]"
            : "border border-line-strong bg-surface text-ink hover:bg-surface-2",
        )}
      >
        <Check className={cn("size-4 transition-transform", value === "going" && "scale-110")} />
        {value === "going" ? "Going" : full ? "Full" : "Going"}
      </button>
      <button
        type="button"
        aria-pressed={value === "interested"}
        disabled={disabled}
        onClick={() => choose("interested")}
        className={cn(
          base,
          h,
          value === "interested"
            ? "bg-coral/15 text-coral ring-1 ring-coral/40"
            : "border border-line-strong bg-surface text-ink-2 hover:bg-surface-2",
        )}
      >
        <Star className={cn("size-4", value === "interested" && "fill-current")} />
        Interested
      </button>
    </div>
  );
}
