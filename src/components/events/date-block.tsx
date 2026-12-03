import { cn } from "@/lib/utils";

const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...o }).format(d);

/** Big gig-poster date block: MON / 13 / FRI. */
export function DateBlock({
  date,
  accent,
  size = "md",
  className,
}: {
  date: Date;
  accent?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-2xl font-display leading-none",
        size === "sm" && "size-14",
        size === "md" && "size-[4.5rem]",
        size === "lg" && "size-28 rounded-3xl",
        className,
      )}
      style={{ background: accent ?? "var(--lime)", color: "#111" }}
    >
      <span className={cn("font-sans font-semibold", size === "lg" ? "text-sm" : "text-[10px]")}>
        {fmt(date, { month: "short" })}
      </span>
      <span className={cn("font-bold tracking-[-0.03em]", size === "sm" ? "text-2xl" : size === "md" ? "text-3xl" : "text-6xl")}>
        {fmt(date, { day: "numeric" })}
      </span>
      <span className={cn("font-sans font-medium opacity-70", size === "lg" ? "text-sm" : "text-[10px]")}>
        {fmt(date, { weekday: "short" })}
      </span>
    </div>
  );
}
