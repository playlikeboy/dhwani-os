import { HATCH, HATCH_CORAL } from "./types";

export function CalendarLegend({ className }: { className?: string }) {
  const item = "flex items-center gap-1.5";
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-ink-3">
        <span className={item}>
          <span className="size-3 rounded-[4px] border border-lime-text/50 bg-lime/10" /> Free
        </span>
        <span className={item}>
          <span className="size-3 rounded-[4px] bg-lime" /> Yours
        </span>
        <span className={item}>
          <span className="size-3 rounded-[4px] border border-line-strong bg-surface-3" /> Reserved
        </span>
        <span className={item}>
          <span className="size-3 rounded-[4px] border border-dashed border-amber bg-amber/15" /> Pending
        </span>
        <span className={item}>
          <span className="size-3 rounded-[4px]" style={{ backgroundImage: HATCH_CORAL }} /> Blocked
        </span>
        <span className={item}>
          <span className="size-3 rounded-[4px] border border-line" style={{ backgroundImage: HATCH }} /> Closed
        </span>
        <span className={item}>
          <span className="size-3 rounded-full bg-coral" /> Club event
        </span>
        <span className={item}>
          <span className="size-3 rotate-45 rounded-[2px] bg-[#9b8cff]" /> Meeting
        </span>
      </div>
    </div>
  );
}
