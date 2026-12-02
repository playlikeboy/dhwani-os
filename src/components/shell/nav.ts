import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  Cog,
  DoorOpen,
  Guitar,
  Home,
  KeyRound,
  Mail,
  Megaphone,
  PartyPopper,
  ScrollText,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Speaker,
  Trophy,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
  /** Visible when the user holds any of these. */
  anyOf?: Permission[];
  match?: string[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const MEMBER_NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { href: "/dashboard", label: "Home", icon: Home },
      { href: "/calendar", label: "Room calendar", icon: CalendarDays },
      { href: "/bookings", label: "My bookings", icon: ClipboardList, match: ["/bookings"] },
      { href: "/keys", label: "Room keys", icon: KeyRound },
    ],
  },
  {
    label: "Society",
    items: [
      { href: "/bands", label: "Bands", icon: Guitar },
      { href: "/members", label: "Musicians", icon: Users },
      { href: "/events", label: "Events", icon: PartyPopper },
      { href: "/meetings", label: "Meetings", icon: CalendarClock },
      { href: "/announcements", label: "Announcements", icon: Megaphone },
    ],
  },
  {
    label: "Practice & Gear",
    items: [
      { href: "/activity", label: "Activity", icon: Activity },
      { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
      { href: "/equipment", label: "Equipment", icon: Speaker },
    ],
  },
];

export const MEMBER_NAV: NavItem[] = MEMBER_NAV_GROUPS.flatMap((g) => g.items);

/** Mobile bottom bar: Home · Book · Bands · Activity · Profile. */
export const MOBILE_NAV: NavItem[] = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/calendar", label: "Book", icon: CalendarPlus, match: ["/calendar", "/bookings"] },
  { href: "/bands", label: "Bands", icon: Guitar },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/profile", label: "Profile", icon: User, match: ["/profile", "/settings"] },
];

export const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: "Operations",
    items: [
      { href: "/admin", label: "Overview", icon: BarChart3 },
      { href: "/admin/bookings", label: "Bookings", icon: ClipboardList, permission: "bookings.manage" },
      { href: "/admin/rooms", label: "Room & schedule", icon: DoorOpen, permission: "rooms.manage" },
      { href: "/admin/keys", label: "Keys", icon: KeyRound, permission: "keys.manage" },
      { href: "/admin/equipment", label: "Equipment", icon: Speaker, anyOf: ["equipment.manage", "equipment.repair"] },
    ],
  },
  {
    label: "Members & Roles",
    items: [
      { href: "/admin/members", label: "Members", icon: Users, permission: "members.view" },
      { href: "/admin/bands", label: "Bands", icon: Guitar, permission: "bands.manage" },
      { href: "/admin/roles", label: "Roles & badges", icon: SlidersHorizontal, anyOf: ["roles.manage", "badges.manage"] },
      { href: "/admin/moderation", label: "Moderation", icon: ShieldAlert, permission: "members.moderate" },
    ],
  },
  {
    label: "Programs & Comms",
    items: [
      { href: "/admin/events", label: "Events", icon: PartyPopper, permission: "events.manage" },
      { href: "/admin/meetings", label: "Meetings", icon: CalendarClock, permission: "meetings.manage" },
      { href: "/admin/announcements", label: "Announcements", icon: Megaphone, permission: "announcements.manage" },
      { href: "/admin/communications", label: "Communications", icon: Send, permission: "communications.send" },
      { href: "/admin/email-log", label: "Email log", icon: Mail, permission: "communications.send" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/analytics", label: "Analytics", icon: Activity, permission: "analytics.view" },
      { href: "/admin/audit-logs", label: "Audit log", icon: ScrollText, permission: "audit.view" },
      { href: "/admin/settings", label: "Club settings", icon: Cog, permission: "settings.manage" },
    ],
  },
];

export const ADMIN_NAV: NavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items);

export const NOTIFICATIONS_ITEM: NavItem = { href: "/notifications", label: "Notifications", icon: Bell };

export function isActive(pathname: string, item: NavItem): boolean {
  const prefixes = item.match ?? [item.href];
  return prefixes.some((p) =>
    p === "/admin" || p === "/dashboard" ? pathname === p : pathname === p || pathname.startsWith(`${p}/`),
  );
}
