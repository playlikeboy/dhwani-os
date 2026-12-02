import { z } from "zod";
import { MUSICAL_ROLES } from "../constants";

const genre = z.string().trim().min(1).max(40);

const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    if (v === "") return true;
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Enter a valid https:// link");

/** Empty string / undefined → null, otherwise a validated https URL. */
const optionalUrl = httpsUrl
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

const accentColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Pick a valid colour");

export const openPositionSchema = z.object({
  role: z.enum(MUSICAL_ROLES),
  note: z
    .string()
    .trim()
    .max(160)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
});

export const openPositionsSchema = z
  .array(openPositionSchema)
  .max(MUSICAL_ROLES.length)
  .refine((list) => new Set(list.map((p) => p.role)).size === list.length, "Each role can only be listed once");

export const createBandSchema = z.object({
  name: z.string().trim().min(2, "Give the band a name").max(60),
  primaryGenre: genre,
  secondaryGenres: z.array(genre).max(6).optional().default([]),
  description: z.string().trim().min(10, "Describe the band in a sentence or two").max(1200),
  tagline: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null)),
  /** Other founding members. The creator is always a founder. */
  founderIds: z.array(z.string().min(1).max(64)).max(40).optional().default([]),
  /** Defaults to the creator. */
  leaderId: z.string().min(1).max(64).optional(),
  logoUrl: optionalUrl,
  accentColor: accentColor.optional(),
  openPositions: openPositionsSchema.optional().default([]),
});
export type CreateBandInput = z.input<typeof createBandSchema>;

export const updateBandSchema = z.object({
  tagline: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .transform((v) => (v ? v : null))
    .optional(),
  description: z.string().trim().min(10, "Describe the band in a sentence or two").max(1200).optional(),
  primaryGenre: genre.optional(),
  secondaryGenres: z.array(genre).max(6).optional(),
  rehearsalInfo: z
    .string()
    .trim()
    .max(400)
    .nullable()
    .transform((v) => (v ? v : null))
    .optional(),
  logoUrl: optionalUrl.optional(),
  accentColor: accentColor.optional(),
  instagramUrl: optionalUrl.optional(),
  youtubeUrl: optionalUrl.optional(),
  spotifyUrl: optionalUrl.optional(),
});
export type UpdateBandInput = z.input<typeof updateBandSchema>;

const shortMessage = z
  .string()
  .trim()
  .max(400)
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const joinRequestSchema = z.object({
  desiredRole: z.enum(MUSICAL_ROLES).optional().nullable(),
  message: shortMessage,
});
export type JoinRequestInput = z.input<typeof joinRequestSchema>;

export const inviteSchema = z.object({
  inviteeId: z.string().min(1).max(64),
  role: z.enum(MUSICAL_ROLES).optional().nullable(),
  message: shortMessage,
});
export type InviteInput = z.input<typeof inviteSchema>;

export const BAND_SORTS = ["active", "recent", "name", "members"] as const;
export type BandSort = (typeof BAND_SORTS)[number];

export const discoverBandsSchema = z.object({
  q: z.string().trim().max(80).optional(),
  genre: z.string().trim().max(40).optional(),
  role: z.enum(MUSICAL_ROLES).optional(),
  openOnly: z.boolean().optional().default(false),
  sort: z.enum(BAND_SORTS).optional().default("active"),
});
export type DiscoverBandsInput = z.input<typeof discoverBandsSchema>;

export const reasonSchema = z.string().trim().min(3, "Give a short reason").max(400);
export const BAND_STATUSES = ["pending", "approved", "rejected", "suspended", "archived"] as const;
export type BandStatus = (typeof BAND_STATUSES)[number];
