import {
  Bell,
  CalendarClock,
  CalendarDays,
  Guitar,
  KeyRound,
  Megaphone,
  PartyPopper,
  ShieldCheck,
  UserCheck,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export const CATEGORY_ICONS: Record<string, { icon: LucideIcon; tone: string }> = {
  booking: { icon: CalendarDays, tone: "bg-lime/20 text-lime-text" },
  reminder: { icon: CalendarClock, tone: "bg-amber/15 text-amber" },
  band: { icon: Guitar, tone: "bg-sage/20 text-sage" },
  event: { icon: PartyPopper, tone: "bg-coral/15 text-coral" },
  announcement: { icon: Megaphone, tone: "bg-coral/15 text-coral" },
  membership: { icon: UserCheck, tone: "bg-lime/20 text-lime-text" },
  admin: { icon: ShieldCheck, tone: "bg-surface-3 text-ink" },
  key: { icon: KeyRound, tone: "bg-amber/15 text-amber" },
  equipment: { icon: Wrench, tone: "bg-sage/20 text-sage" },
  meeting: { icon: Users, tone: "bg-lime/20 text-lime-text" },
};

export const FALLBACK_ICON = { icon: Bell, tone: "bg-surface-3 text-ink-2" };

export const categoryIcon = (c: string) => CATEGORY_ICONS[c] ?? FALLBACK_ICON;
