/**
 * Dhwani OS — database schema (Drizzle ORM, PostgreSQL / Neon).
 *
 * Conventions
 * - Better Auth owns `users`, `sessions`, `accounts`, `verifications` (text ids).
 * - Every other table uses uuid primary keys and timestamptz columns.
 * - Booking intervals are real instants (`timestamptz`). Display conversion to
 *   Asia/Kolkata happens at the edge (see src/lib/time.ts).
 * - Double booking is prevented by a PostgreSQL EXCLUDE constraint declared in
 *   drizzle/0001_constraints.sql (Drizzle cannot express exclusion constraints).
 * - History is never hard-deleted: bands are archived, memberships get `left_at`,
 *   bookings get a status + booking_events trail, moderation actions are reversed.
 */
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ────────────────────────────── Enums ────────────────────────────── */

export const membershipStatus = pgEnum("membership_status", ["pending", "active", "rejected", "removed"]);
export const clubRole = pgEnum("club_role", ["super_admin", "admin", "moderator", "member"]);
export const musicalRole = pgEnum("musical_role", [
  "vocalist",
  "guitarist",
  "bassist",
  "drummer",
  "keyboardist",
  "pianist",
  "percussionist",
  "violinist",
  "flautist",
  "composer",
  "producer",
  "sound_engineer",
  "other",
]);
export const experienceLevel = pgEnum("experience_level", ["beginner", "intermediate", "advanced", "professional"]);
export const profileVisibility = pgEnum("profile_visibility", ["members", "admins"]);
export const bookingType = pgEnum("booking_type", ["individual", "band"]);
export const bookingStatus = pgEnum("booking_status", [
  "pending",
  "confirmed",
  "cancelled",
  "declined",
  "completed",
  "no_show",
]);
export const attendanceMethod = pgEnum("attendance_method", ["check_in", "admin"]);
export const bandStatus = pgEnum("band_status", ["pending", "approved", "rejected", "suspended", "archived"]);
export const bandMemberRole = pgEnum("band_member_role", ["leader", "co_leader", "member"]);
export const requestStatus = pgEnum("request_status", ["pending", "accepted", "rejected", "withdrawn", "expired"]);
export const moderationType = pgEnum("moderation_type", ["suspension", "room_ban", "removal", "warning"]);
export const activityType = pgEnum("activity_type", [
  "individual_session",
  "band_rehearsal",
  "event_participation",
  "performance",
  "contribution",
]);
export const eventType = pgEnum("event_type", [
  "performance",
  "festival",
  "jam",
  "audition",
  "competition",
  "workshop",
  "rehearsal",
  "meeting",
]);
export const eventStatus = pgEnum("event_status", ["draft", "published", "cancelled", "completed"]);
export const rsvpStatus = pgEnum("rsvp_status", ["going", "interested", "cancelled"]);
export const participantRole = pgEnum("participant_role", ["performer", "organizer", "volunteer", "crew"]);
export const announcementScope = pgEnum("announcement_scope", ["club", "band"]);
export const announcementPriority = pgEnum("announcement_priority", ["normal", "important"]);
export const equipmentCategory = pgEnum("equipment_category", [
  "guitar",
  "bass",
  "drums",
  "keyboard",
  "microphone",
  "audio_interface",
  "speaker",
  "amplifier",
  "cable",
  "stand",
  "other",
]);
export const equipmentCondition = pgEnum("equipment_condition", [
  "new",
  "good",
  "fair",
  "needs_repair",
  "out_of_service",
]);
export const equipmentRequestStatus = pgEnum("equipment_request_status", [
  "pending",
  "approved",
  "rejected",
  "issued",
  "returned",
  "cancelled",
]);

/* ─────────────────────────── Better Auth ─────────────────────────── */

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("accounts_user_idx").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/* ───────────────────────── Members & roles ───────────────────────── */

export const userProfiles = pgTable(
  "user_profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    collegeEmail: text("college_email"),
    /** College roll number, e.g. BTECH/10066/23. Admin-visible only. */
    rollNo: text("roll_no"),
    /** Calendar year of joining college; shown as a batch badge (2024 → "K24"). */
    entryYear: integer("entry_year"),
    academicYear: integer("academic_year"),
    department: text("department"),
    primaryRole: musicalRole("primary_role").notNull(),
    secondaryRoles: musicalRole("secondary_roles").array().notNull().default(sql`'{}'::musical_role[]`),
    instruments: text("instruments").array().notNull().default(sql`'{}'::text[]`),
    genres: text("genres").array().notNull().default(sql`'{}'::text[]`),
    bio: text("bio"),
    experienceLevel: experienceLevel("experience_level").notNull().default("beginner"),
    visibility: profileVisibility("visibility").notNull().default("members"),
    showUpcomingSessions: boolean("show_upcoming_sessions").notNull().default(true),
    lookingForBand: boolean("looking_for_band").notNull().default(false),
    isDemo: boolean("is_demo").notNull().default(false),
    onboardedAt: ts("onboarded_at").notNull().defaultNow(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("academic_year_range", sql`${t.academicYear} IS NULL OR ${t.academicYear} BETWEEN 1 AND 6`),
    check("entry_year_range", sql`${t.entryYear} IS NULL OR ${t.entryYear} BETWEEN 1990 AND 2100`),
    uniqueIndex("user_profiles_roll_no_unique")
      .on(sql`upper(${t.rollNo})`)
      .where(sql`${t.rollNo} IS NOT NULL`),
    index("user_profiles_entry_year_idx").on(t.entryYear),
    index("user_profiles_primary_role_idx").on(t.primaryRole),
  ],
);

export const clubMemberships = pgTable(
  "club_memberships",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    status: membershipStatus("status").notNull().default("pending"),
    role: clubRole("role").notNull().default("member"),
    appliedAt: ts("applied_at").notNull().defaultNow(),
    decidedAt: ts("decided_at"),
    decidedBy: text("decided_by").references(() => users.id),
    decisionReason: text("decision_reason"),
    joinedAt: ts("joined_at"),
    updatedAt: updatedAt(),
  },
  (t) => [index("club_memberships_status_idx").on(t.status)],
);

export const permissions = pgTable("permissions", {
  key: text("key").primaryKey(),
  description: text("description").notNull(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    role: clubRole("role").notNull(),
    permissionKey: text("permission_key")
      .notNull()
      .references(() => permissions.key, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.role, t.permissionKey] })],
);

/** Per-member overrides: granted=true adds a permission, granted=false removes one the role gives. */
export const memberPermissions = pgTable(
  "member_permissions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key")
      .notNull()
      .references(() => permissions.key, { onDelete: "cascade" }),
    granted: boolean("granted").notNull(),
    grantedBy: text("granted_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.permissionKey] })],
);

export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: moderationType("type").notNull(),
    reason: text("reason").notNull(),
    startsAt: ts("starts_at").notNull().defaultNow(),
    /** null = indefinite */
    endsAt: ts("ends_at"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    reversedAt: ts("reversed_at"),
    reversedBy: text("reversed_by").references(() => users.id),
    reversalReason: text("reversal_reason"),
  },
  (t) => [
    index("moderation_user_type_idx").on(t.userId, t.type),
    check("moderation_window", sql`${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
  ],
);

/* ───────────────────────────── Rooms ───────────────────────────── */

export const rooms = pgTable("rooms", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  description: text("description"),
  location: text("location"),
  capacity: integer("capacity").notNull().default(10),
  /** Secret shown (as QR) inside the physical room; required for self check-in. */
  checkInCode: text("check_in_code").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Weekly windows in Asia/Kolkata local minutes. weekday: 0=Sunday … 6=Saturday. end_minute may be 1440 (24:00). */
export const roomAvailability = pgTable(
  "room_availability",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    startMinute: integer("start_minute").notNull(),
    endMinute: integer("end_minute").notNull(),
  },
  (t) => [
    index("room_availability_room_idx").on(t.roomId, t.weekday),
    check("weekday_range", sql`${t.weekday} BETWEEN 0 AND 6`),
    check(
      "minute_range",
      sql`${t.startMinute} >= 0 AND ${t.endMinute} <= 1440 AND ${t.startMinute} < ${t.endMinute}`,
    ),
  ],
);

export const roomBlocks = pgTable(
  "room_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    reason: text("reason").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    cancelledAt: ts("cancelled_at"),
  },
  (t) => [
    index("room_blocks_room_time_idx").on(t.roomId, t.startsAt),
    check("room_block_window", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

/* ──────────────────────────── Bands ──────────────────────────── */

export const bands = pgTable(
  "bands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    tagline: text("tagline"),
    description: text("description").notNull(),
    primaryGenre: text("primary_genre").notNull(),
    secondaryGenres: text("secondary_genres").array().notNull().default(sql`'{}'::text[]`),
    logoUrl: text("logo_url"),
    accentColor: text("accent_color").notNull().default("#c6f432"),
    rehearsalInfo: text("rehearsal_info"),
    instagramUrl: text("instagram_url"),
    youtubeUrl: text("youtube_url"),
    spotifyUrl: text("spotify_url"),
    status: bandStatus("status").notNull().default("pending"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    decidedBy: text("decided_by").references(() => users.id),
    decidedAt: ts("decided_at"),
    decisionReason: text("decision_reason"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: ts("archived_at"),
  },
  (t) => [
    uniqueIndex("bands_name_ci_idx").on(sql`lower(${t.name})`),
    index("bands_status_idx").on(t.status),
  ],
);

export const bandOpenPositions = pgTable(
  "band_open_positions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id, { onDelete: "cascade" }),
    role: musicalRole("role").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("band_open_positions_unique").on(t.bandId, t.role)],
);

export const bandMembers = pgTable(
  "band_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: bandMemberRole("role").notNull().default("member"),
    instrument: musicalRole("instrument"),
    joinedAt: ts("joined_at").notNull().defaultNow(),
    leftAt: ts("left_at"),
  },
  (t) => [
    // A member cannot be in the same band twice at the same time.
    uniqueIndex("band_members_active_unique")
      .on(t.bandId, t.userId)
      .where(sql`${t.leftAt} IS NULL`),
    index("band_members_user_idx").on(t.userId),
  ],
);

export const bandMembershipHistory = pgTable(
  "band_membership_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    action: text("action").notNull(), // founded | joined | left | removed | role_changed | leadership_transferred
    actorId: text("actor_id").references(() => users.id),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("band_history_band_idx").on(t.bandId, t.createdAt)],
);

export const bandJoinRequests = pgTable(
  "band_join_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    desiredRole: musicalRole("desired_role"),
    message: text("message"),
    status: requestStatus("status").notNull().default("pending"),
    createdAt: createdAt(),
    decidedAt: ts("decided_at"),
    decidedBy: text("decided_by").references(() => users.id),
  },
  (t) => [
    uniqueIndex("band_join_requests_pending_unique")
      .on(t.bandId, t.userId)
      .where(sql`${t.status} = 'pending'`),
    index("band_join_requests_user_idx").on(t.userId),
  ],
);

export const bandInvitations = pgTable(
  "band_invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id),
    inviteeId: text("invitee_id")
      .notNull()
      .references(() => users.id),
    inviterId: text("inviter_id")
      .notNull()
      .references(() => users.id),
    role: musicalRole("role"),
    message: text("message"),
    status: requestStatus("status").notNull().default("pending"),
    createdAt: createdAt(),
    respondedAt: ts("responded_at"),
  },
  (t) => [
    uniqueIndex("band_invitations_pending_unique")
      .on(t.bandId, t.inviteeId)
      .where(sql`${t.status} = 'pending'`),
    index("band_invitations_invitee_idx").on(t.inviteeId),
  ],
);

/* ─────────────────────────── Bookings ─────────────────────────── */

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id),
    title: text("title").notNull(),
    type: bookingType("type").notNull(),
    bandId: uuid("band_id").references(() => bands.id),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    /** Admin who created it on someone's behalf, if any. */
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    purpose: text("purpose").notNull().default("practice"),
    notes: text("notes"),
    requestedEquipment: text("requested_equipment"),
    status: bookingStatus("status").notNull().default("confirmed"),
    decidedBy: text("decided_by").references(() => users.id),
    decidedAt: ts("decided_at"),
    cancelledBy: text("cancelled_by").references(() => users.id),
    cancelledAt: ts("cancelled_at"),
    cancelReason: text("cancel_reason"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bookings_room_time_idx").on(t.roomId, t.startsAt),
    index("bookings_requested_by_idx").on(t.requestedBy, t.startsAt),
    index("bookings_band_idx").on(t.bandId, t.startsAt),
    index("bookings_status_idx").on(t.status),
    check("booking_window", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "booking_band_type",
      sql`(${t.type} = 'band' AND ${t.bandId} IS NOT NULL) OR (${t.type} = 'individual' AND ${t.bandId} IS NULL)`,
    ),
  ],
);

export const bookingParticipants = pgTable(
  "booking_participants",
  {
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    addedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.userId] }), index("booking_participants_user_idx").on(t.userId)],
);

export const bookingAttendance = pgTable(
  "booking_attendance",
  {
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    method: attendanceMethod("method").notNull(),
    checkedInAt: ts("checked_in_at").notNull().defaultNow(),
    recordedBy: text("recorded_by")
      .notNull()
      .references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.bookingId, t.userId] })],
);

/** Append-only lifecycle trail for every booking (create, approve, cancel, modify, attendance …). */
export const bookingEvents = pgTable(
  "booking_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    actorId: text("actor_id").references(() => users.id),
    action: text("action").notNull(),
    fromStatus: bookingStatus("from_status"),
    toStatus: bookingStatus("to_status"),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("booking_events_booking_idx").on(t.bookingId, t.createdAt)],
);

/* ─────────────────────────── Activity ─────────────────────────── */

/**
 * Verified musical activity. Rows exist only for attended sessions, event participation
 * or admin-approved contributions — never for mere reservations.
 */
export const memberActivities = pgTable(
  "member_activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: activityType("type").notNull(),
    /** Local (Asia/Kolkata) calendar day of the activity — what the graph cell is keyed on. */
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    occurredAt: ts("occurred_at").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(0),
    bookingId: uuid("booking_id").references(() => bookings.id),
    eventId: uuid("event_id"),
    bandId: uuid("band_id").references(() => bands.id),
    description: text("description").notNull(),
    verifiedBy: text("verified_by").references(() => users.id),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("member_activities_user_day_idx").on(t.userId, t.occurredOn),
    uniqueIndex("member_activities_booking_unique")
      .on(t.userId, t.bookingId)
      .where(sql`${t.bookingId} IS NOT NULL`),
    uniqueIndex("member_activities_event_unique")
      .on(t.userId, t.eventId, t.type)
      .where(sql`${t.eventId} IS NOT NULL`),
  ],
);

export const bandActivities = pgTable(
  "band_activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bandId: uuid("band_id")
      .notNull()
      .references(() => bands.id),
    type: activityType("type").notNull(),
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    occurredAt: ts("occurred_at").notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(0),
    attendees: integer("attendees").notNull().default(0),
    bookingId: uuid("booking_id").references(() => bookings.id),
    eventId: uuid("event_id"),
    description: text("description").notNull(),
    revokedAt: ts("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("band_activities_band_day_idx").on(t.bandId, t.occurredOn),
    uniqueIndex("band_activities_booking_unique")
      .on(t.bandId, t.bookingId)
      .where(sql`${t.bookingId} IS NOT NULL`),
    uniqueIndex("band_activities_event_unique")
      .on(t.bandId, t.eventId)
      .where(sql`${t.eventId} IS NOT NULL`),
  ],
);

/* ──────────────────────────── Events ──────────────────────────── */

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    slug: text("slug").notNull().unique(),
    type: eventType("type").notNull(),
    description: text("description").notNull(),
    venue: text("venue").notNull(),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    status: eventStatus("status").notNull().default("draft"),
    registrationOpen: boolean("registration_open").notNull().default(true),
    capacity: integer("capacity"),
    accentColor: text("accent_color").notNull().default("#ff6b4a"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    publishedAt: ts("published_at"),
    isDemo: boolean("is_demo").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("events_starts_idx").on(t.startsAt),
    check("event_window", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

export const eventRegistrations = pgTable(
  "event_registrations",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    status: rsvpStatus("status").notNull().default("going"),
    registeredAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

export const eventParticipants = pgTable(
  "event_participants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id),
    userId: text("user_id").references(() => users.id),
    bandId: uuid("band_id").references(() => bands.id),
    role: participantRole("role").notNull().default("performer"),
    attended: boolean("attended").notNull().default(false),
    addedBy: text("added_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("participant_target", sql`(${t.userId} IS NOT NULL) <> (${t.bandId} IS NOT NULL)`),
    uniqueIndex("event_participants_user_unique")
      .on(t.eventId, t.userId, t.role)
      .where(sql`${t.userId} IS NOT NULL`),
    uniqueIndex("event_participants_band_unique")
      .on(t.eventId, t.bandId, t.role)
      .where(sql`${t.bandId} IS NOT NULL`),
  ],
);

/* ───────────────────── Community & notifications ───────────────────── */

export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    scope: announcementScope("scope").notNull().default("club"),
    bandId: uuid("band_id").references(() => bands.id),
    priority: announcementPriority("priority").notNull().default("normal"),
    pinned: boolean("pinned").notNull().default(false),
    authorId: text("author_id")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    archivedAt: ts("archived_at"),
  },
  (t) => [
    index("announcements_scope_idx").on(t.scope, t.createdAt),
    check(
      "announcement_band_scope",
      sql`(${t.scope} = 'band' AND ${t.bandId} IS NOT NULL) OR (${t.scope} = 'club' AND ${t.bandId} IS NULL)`,
    ),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: text("category").notNull(), // booking | band | event | announcement | admin | membership
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    /** Prevents duplicate notifications for the same underlying fact (anti-spam). */
    dedupeKey: text("dedupe_key"),
    readAt: ts("read_at"),
    pushedAt: ts("pushed_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    uniqueIndex("notifications_dedupe_unique")
      .on(t.userId, t.dedupeKey)
      .where(sql`${t.dedupeKey} IS NOT NULL`),
  ],
);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  bookings: boolean("bookings").notNull().default(true),
  bands: boolean("bands").notNull().default(true),
  events: boolean("events").notNull().default(true),
  announcements: boolean("announcements").notNull().default(true),
  reminders: boolean("reminders").notNull().default(true),
  push: boolean("push").notNull().default(false),
  email: boolean("email").notNull().default(false),
  updatedAt: updatedAt(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: createdAt(),
});

/* ─────────────────────────── Equipment ─────────────────────────── */

export const equipment = pgTable(
  "equipment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: equipmentCategory("category").notNull(),
    brand: text("brand"),
    imageUrl: text("image_url"),
    quantity: integer("quantity").notNull().default(1),
    condition: equipmentCondition("condition").notNull().default("good"),
    storageLocation: text("storage_location"),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("equipment_quantity", sql`${t.quantity} >= 0`)],
);

export const equipmentMaintenance = pgTable("equipment_maintenance", {
  id: uuid("id").primaryKey().defaultRandom(),
  equipmentId: uuid("equipment_id")
    .notNull()
    .references(() => equipment.id),
  description: text("description").notNull(),
  conditionAfter: equipmentCondition("condition_after"),
  performedAt: ts("performed_at").notNull().defaultNow(),
  recordedBy: text("recorded_by")
    .notNull()
    .references(() => users.id),
});

export const equipmentRequests = pgTable(
  "equipment_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    equipmentId: uuid("equipment_id")
      .notNull()
      .references(() => equipment.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    bookingId: uuid("booking_id").references(() => bookings.id),
    quantity: integer("quantity").notNull().default(1),
    status: equipmentRequestStatus("status").notNull().default("pending"),
    note: text("note"),
    decidedBy: text("decided_by").references(() => users.id),
    issuedAt: ts("issued_at"),
    returnedAt: ts("returned_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("equipment_requests_status_idx").on(t.status), check("eq_req_qty", sql`${t.quantity} > 0`)],
);

/* ─────────────────────── Settings, audit, limits ─────────────────────── */

export const clubSettings = pgTable("club_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by").references(() => users.id),
  updatedAt: updatedAt(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    actorId: text("actor_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
    index("audit_logs_created_idx").on(t.createdAt),
    index("audit_logs_actor_idx").on(t.actorId),
  ],
);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: ts("reset_at").notNull(),
});
