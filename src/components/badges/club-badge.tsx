import { Award, Crown, Mic2, Music2, Shield, Sparkles, Star, Wrench } from "lucide-react";
import type { BadgeIconKey, BadgeToneKey } from "@/lib/badges";
import { cn } from "@/lib/utils";

const ICON_MAP: Record<BadgeIconKey, typeof Award> = {
  crown: Crown,
  shield: Shield,
  award: Award,
  star: Star,
  music: Music2,
  mic: Mic2,
  wrench: Wrench,
  sparkles: Sparkles,
};

const TONE_MAP: Record<BadgeToneKey, string> = {
  coral: "border-coral/30 bg-coral/12 text-coral",
  amber: "border-amber/35 bg-amber/12 text-amber",
  lime: "border-lime-text/30 bg-lime/18 text-lime-text",
  sage: "border-sage/35 bg-sage/15 text-sage",
  neutral: "border-line-strong bg-surface-2 text-ink-2",
  ink: "border-ink/20 bg-ink text-bg",
};

export function BadgeGlyph({ icon, className }: { icon: BadgeIconKey; className?: string }) {
  const Icon = ICON_MAP[icon] ?? Award;
  return <Icon className={cn("size-3.5 shrink-0", className)} aria-hidden />;
}

export function ClubBadgePill({
  name,
  icon = "award",
  tone = "lime",
  note,
  size = "sm",
  className,
}: {
  name: string;
  icon?: BadgeIconKey;
  tone?: BadgeToneKey;
  note?: string | null;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-medium",
        TONE_MAP[tone] ?? TONE_MAP.lime,
        size === "xs" && "px-2 py-0.5 text-[11px]",
        size === "sm" && "px-2.5 py-0.5 text-xs",
        size === "md" && "px-3 py-1 text-[13px]",
        className,
      )}
    >
      <BadgeGlyph icon={icon} className={size === "xs" ? "size-3" : "size-3.5"} />
      <span>{name}</span>
      {note ? <span className="opacity-75">· {note}</span> : null}
    </span>
  );
}
