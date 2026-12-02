export const PERMISSIONS = {
  "members.view": "See every registered person, including pending and removed",
  "members.approve": "Approve or reject membership applications",
  "members.moderate": "Warn, suspend and revoke room access",
  "members.remove": "Remove members from the club",
  "roles.manage": "Change roles and fine-grained permissions",
  "badges.manage": "Create club badges and assign office-bearer titles",
  "bookings.manage": "Approve, modify, cancel bookings and record attendance",
  "rooms.manage": "Configure rooms, schedules and maintenance blocks",
  "bands.manage": "Approve, suspend, archive and manage bands",
  "events.manage": "Create and manage events",
  "announcements.manage": "Publish club announcements",
  "equipment.manage": "Manage the equipment inventory",
  "settings.manage": "Change club settings",
  "audit.view": "Read the audit log",
  "analytics.view": "See administrative analytics",
  "keys.manage": "Correct key records, mark keys missing/recovered, resolve disputes",
  "equipment.repair": "Acknowledge issue reports and update repair progress",
  "meetings.manage": "Schedule, reschedule and cancel club meetings",
  "communications.send": "Send bulk emails and urgent announcements",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export type ClubRole = "super_admin" | "admin" | "moderator" | "member";
export const ROLE_RANK: Record<ClubRole, number> = { member: 0, moderator: 1, admin: 2, super_admin: 3 };
export const ROLE_LABEL: Record<ClubRole, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  moderator: "Moderator",
  member: "Member",
};

/** Seeded into role_permissions; editable afterwards (super_admin always has everything). */
export const DEFAULT_ROLE_PERMISSIONS: Record<ClubRole, Permission[]> = {
  super_admin: ALL_PERMISSIONS,
  admin: ALL_PERMISSIONS,
  moderator: [
    "members.view",
    "members.approve",
    "members.moderate",
    "announcements.manage",
    "analytics.view",
    "keys.manage",
    "equipment.repair",
  ],
  member: [],
};
