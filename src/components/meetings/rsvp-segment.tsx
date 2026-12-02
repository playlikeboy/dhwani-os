"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, HelpCircle, X } from "lucide-react";
import { toast } from "sonner";
import { rsvpMeetingAction } from "@/server/actions/meetings";
import { haptic, play } from "@/lib/sound";
import { cn } from "@/lib/utils";

type Rsvp = "going" | "maybe" | "not_going";

const OPTIONS: Array<{ value: Rsvp; label: string; icon: React.ReactNode; on: string }> = [
  { value: "going", label: "Going", icon: <Check />, on: "bg-lime text-lime-ink shadow-[0_8px_24px_-10px_var(--lime)]" },
  { value: "maybe", label: "Maybe", icon: <HelpCircle />, on: "bg-amber text-[#1d1500]" },
  { value: "not_going", label: "Not going", icon: <X />, on: "bg-surface-3 text-ink" },
];

/** Optimistic Going / Maybe / Not going control. */
export function MeetingRsvp({
  meetingId,
  initial,
  disabled,
  size = "md",
  className,
}: {
  meetingId: string;
  initial: Rsvp | null;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = React.useState<Rsvp | null>(initial);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setValue(initial), [initial]);

  const choose = async (next: Rsvp) => {
    if (busy || next === value) return;
    const prev = value;
    setValue(next);
    setBusy(true);
    if (next === "going") {
      play("success");
      haptic([10, 30, 10]);
    } else play("tap");
    const res = await rsvpMeetingAction({ meetingId, status: next });
    setBusy(false);
    if (!res.ok) {
      setValue(prev);
      play("error");
      toast.error(res.error);
      return;
    }
    toast.success(next === "going" ? "See you there!" : next === "maybe" ? "Marked as maybe" : "Thanks for letting us know");
    router.refresh();
  };

  const h = size === "sm" ? "h-9 px-2.5 text-[13px]" : "h-11 px-2.5 text-sm sm:px-4";
  return (
    <div className={cn("flex gap-2", className)} role="radiogroup" aria-label="Your RSVP">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => choose(o.value)}
          data-sound="off"
          className={cn(
            "inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-all duration-200 active:scale-95 disabled:opacity-50 [&_svg]:size-4",
            h,
            value === o.value ? o.on : "border border-line-strong bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
