import { z } from "zod";
import { EXPERIENCE_LEVELS, MUSICAL_ROLES } from "../constants";

const tag = z.string().trim().min(1).max(40);

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(80),
  displayName: z.string().trim().min(2, "Pick a display name").max(40),
  collegeEmail: z
    .string()
    .trim()
    .toLowerCase()
    .max(120)
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email")
    .optional()
    .default(""),
  rollNo: z
    .string()
    .trim()
    .toUpperCase()
    .min(3, "Enter your roll number")
    .max(30)
    .regex(/^[A-Z0-9][A-Z0-9/\-. ]*$/, "Use letters, digits, / and - only"),
  entryYear: z.coerce
    .number()
    .int()
    .min(1990, "Enter the year you joined college")
    .max(new Date().getFullYear() + 1, "That year is in the future"),
  academicYear: z.coerce.number().int().min(1).max(6),
  department: z.string().trim().min(2, "Select your department").max(80),
  primaryRole: z.enum(MUSICAL_ROLES),
  secondaryRoles: z.array(z.enum(MUSICAL_ROLES)).max(6).default([]),
  instruments: z.array(tag).max(12).default([]),
  genres: z.array(tag).min(1, "Pick at least one genre").max(12),
  bio: z.string().trim().max(400).optional().default(""),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  lookingForBand: z.boolean().optional().default(false),
});
export type ProfileInput = z.input<typeof profileSchema>;

export const privacySchema = z.object({
  visibility: z.enum(["members", "admins"]),
  showUpcomingSessions: z.boolean(),
});
