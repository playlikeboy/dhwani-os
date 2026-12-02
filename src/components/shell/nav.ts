import {
  Activity,
  BarChart3,
  Bell,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  Cog,
  Guitar,
  Home,
  Megaphone,
  PartyPopper,
  ScrollText,
  ShieldAlert,
  SlidersHorizontal,
  Speaker,
  User,
  Users,
  DoorOpen,
  Trophy,
  KeyRound,
  Mail,
  Send,
  CalendarClock,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; icon: LucideIcon; permission?: Permission; /** Visible when the user holds any of these. */ anyOf?: Permission[]; match?: string[] };

export const MEMBER_NAV: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/keys", label: "Keys", icon: KeyRound },
  { href: "/calendar", label: "Room calendar", icon: CalendarDays },
  { href: "/bookings", label: "My bookings", icon: ClipboardList, match: ["/bookings"] },
  { href: "/bands", label: "Bands", icon: Guitar },
  { href: "/members", label: "Musicians", icon: Users },
  { href: "/events", label: "Events", icon: PartyPopper },
  { href: "/meetings", label: "Meetings", icon: CalendarClock },
  { href: "/announcements", label: "Announcements", icon: Megaphone },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/equipment", label: "Gear", icon: Speaker },
];

/** Mobile bottom bar: Home · Book · Bands · Activity · Profile (per product spec). */
export const MOBILE_NAV: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/calendar", label: "Book", icon: CalendarPlus, match: ["/calendar", "/bookings"] },
  { href: "/bands", label: "Bands", icon: Guitar },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/profile", label: "Profile", icon: User, match: ["/profile", "/settings"] },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: BarChart3 },
  { href: "/admin/keys", label: "Keys", icon: KeyRound, permission: "keys.manage" },
  { href: "/admin/members", label: "Members", icon: Users, permission: "members.view" },
  { href: "/admin/bands", label: "Bands", icon: Guitar, permission: "bands.manage" },
  { href: "/admin/bookings", label: "Bookings", icon: ClipboardList, permission: "bookings.manage" },
  { href: "/admin/rooms", label: "Room & schedule", icon: DoorOpen, permission: "rooms.manage" },
  { href: "/admin/events", label: "Events", icon: PartyPopper, permission: "events.manage" },
  { href: "/admin/equipment", label: "Equipment", icon: Speaker, anyOf: ["equipment.manage", "equipment.repair"] },
  { href: "/admin/announcements", label: "Announcements", icon: Megaphone, permission: "announcements.manage" },
  { href: "/admin/meetings", label: "Meetings", icon: CalendarClock, permission: "meetings.manage" },
  { href: "/admin/communications", label: "Communications", icon: Send, permission: "communications.send" },
  { href: "/admin/email-log", label: "Email log", icon: Mail, permission: "communications.send" },
  { href: "/admin/analytics", label: "Analytics", icon: Activity, permission: "analytics.view" },
  { href: "/admin/moderation", label: "Moderation", icon: ShieldAlert, permission: "members.moderate" },
  { href: "/admin/roles", label: "Roles & admins", icon: SlidersHorizontal, permission: "roles.manage" },
  { href: "/admin/audit-logs", label: "Audit log", icon: ScrollText, permission: "audit.view" },
  { href: "/admin/settings", label: "Club settings", icon: Cog, permission: "settings.manage" },
];

export const NOTIFICATIONS_ITEM: NavItem = { href: "/notifications", label: "Notifications", icon: Bell };

export function isActive(pathname: string, item: NavItem): boolean {
  const prefixes = item.match ?? [item.href];
  return prefixes.some((p) =>
    p === "/admin" || p === "/dashboard" ? pathname === p : pathname === p || pathname.startsWith(`${p}/`),
  );
}
