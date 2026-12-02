import { z } from "zod";

export const bookingSettingsSchema = z.object({
  defaultDurationMinutes: z.number().int().min(15).max(720).default(60),
  slotIncrementMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]).default(30),
  minDurationMinutes: z.number().int().min(15).max(720).default(30),
  maxDurationMinutes: z.number().int().min(30).max(1440).default(180),
  dailyLimit: z.number().int().min(1).max(20).default(2),
  weeklyLimit: z.number().int().min(1).max(50).default(6),
  maxAdvanceDays: z.number().int().min(1).max(180).default(14),
  minNoticeMinutes: z.number().int().min(0).max(10080).default(30),
  cancellationCutoffMinutes: z.number().int().min(0).max(10080).default(60),
  bufferMinutes: z.number().int().min(0).max(120).default(0),
  requireApproval: z.boolean().default(false),
  maxParticipants: z.number().int().min(1).max(100).default(12),
  checkInEarlyMinutes: z.number().int().min(0).max(120).default(15),
  noShowGraceMinutes: z.number().int().min(0).max(1440).default(60),
});

export const clubSettingsSchema = z.object({
  name: z.string().min(1).max(80).default("Dhwani"),
  fullName: z.string().max(120).default("Dhwani — Music Society of BIT Mesra"),
  tagline: z.string().max(160).default("Make music. Find your people. Own the stage."),
  academicYear: z.string().max(20).default("2026-27"),
  academicYearStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default("2026-07-15"),
  semesterName: z.string().max(40).default("Odd Semester 2026"),
  semesterStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default("2026-07-15"),
  semesterEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default("2026-12-15"),
  instagramUrl: z.string().max(200).default("https://www.instagram.com/dhwani.bitmesra"),
  youtubeUrl: z.string().max(200).default("https://youtube.com/@dhwani-musicclubbitmesra4525"),
});

export const membershipSettingsSchema = z.object({
  requireApproval: z.boolean().default(true),
});

export const bandSettingsSchema = z.object({
  requireApproval: z.boolean().default(true),
  maxBandsPerMember: z.number().int().min(1).max(20).default(5),
  maxMembersPerBand: z.number().int().min(2).max(40).default(12),
});

export const visibilitySettingsSchema = z.object({
  showBookerNames: z.boolean().default(true),
  directoryEnabled: z.boolean().default(true),
});

export const activitySettingsSchema = z.object({
  minCountedMinutes: z.number().int().min(0).max(240).default(30),
  countEvents: z.boolean().default(true),
});

export const notificationSettingsSchema = z.object({
  reminderMinutesBefore: z.number().int().min(5).max(1440).default(60),
  notifyAdminsOnPending: z.boolean().default(true),
});

export const meetingSettingsSchema = z.object({
  /** Minutes before a meeting for the first reminder (0 = off). */
  firstReminderMinutes: z.number().int().min(0).max(10080).default(1440),
  /** Minutes before a meeting for the second reminder (0 = off). */
  secondReminderMinutes: z.number().int().min(0).max(10080).default(60),
});

export const settingsSchema = z.object({
  booking: bookingSettingsSchema.prefault({}),
  club: clubSettingsSchema.prefault({}),
  membership: membershipSettingsSchema.prefault({}),
  bands: bandSettingsSchema.prefault({}),
  visibility: visibilitySettingsSchema.prefault({}),
  activity: activitySettingsSchema.prefault({}),
  notifications: notificationSettingsSchema.prefault({}),
  meetings: meetingSettingsSchema.prefault({}),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingsSection = keyof Settings;
export const SETTINGS_SECTIONS = Object.keys(settingsSchema.shape) as SettingsSection[];
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});
