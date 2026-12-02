import { z } from "zod";

export const CAMPAIGN_AUDIENCES = [
  "all_active",
  "all_registered",
  "selected",
  "academic_year",
  "band_leaders",
  "bands",
  "core_team",
] as const;
export type CampaignAudience = (typeof CAMPAIGN_AUDIENCES)[number];

export const AUDIENCE_LABELS: Record<CampaignAudience, string> = {
  all_active: "All active members",
  all_registered: "All registered members",
  selected: "Selected members",
  academic_year: "Batch (entry year)",
  band_leaders: "Band leaders",
  bands: "Specific bands",
  core_team: "Core team",
};

/** Above this many recipients the composer shows a large-send warning. */
export const LARGE_SEND_THRESHOLD = 100;

/** Shape only (no "must pick something" rules) — used when resolving stored audiences. */
export const audienceBaseSchema = z.object({
  audience: z.enum(CAMPAIGN_AUDIENCES).default("all_active"),
  audienceYear: z.number().int().min(1990).max(2100).nullish(),
  audienceBandIds: z.array(z.uuid()).max(100).default([]),
  selectedUserIds: z.array(z.string().min(1).max(100)).max(2000).default([]),
});

export const audienceSchema = audienceBaseSchema.superRefine((v, ctx) => {
    if (v.audience === "academic_year" && !v.audienceYear)
      ctx.addIssue({ code: "custom", message: "Pick a batch", path: ["audienceYear"] });
    if (v.audience === "bands" && v.audienceBandIds.length === 0)
      ctx.addIssue({ code: "custom", message: "Pick at least one band", path: ["audienceBandIds"] });
    if (v.audience === "selected" && v.selectedUserIds.length === 0)
      ctx.addIssue({ code: "custom", message: "Pick at least one member", path: ["selectedUserIds"] });
  });
export type AudienceInput = z.input<typeof audienceSchema>;

export const campaignDraftSchema = z.object({
  campaignId: z.uuid().optional(),
  subject: z.string().trim().min(3, "Add a subject").max(150),
  body: z.string().trim().min(1, "Write the email").max(20_000),
  audience: audienceSchema,
});
export type CampaignDraftInput = z.input<typeof campaignDraftSchema>;

export const previewSchema = z.object({
  subject: z.string().max(150).default(""),
  body: z.string().max(20_000).default(""),
});

export const sendNowSchema = z.object({
  campaignId: z.uuid(),
  /** The count the admin confirmed. If the audience changed since, sending is refused. */
  expectedCount: z.number().int().nonnegative(),
});
export const scheduleSchema = z.object({
  campaignId: z.uuid(),
  scheduledAt: z.coerce.date(),
});
export const campaignIdSchema = z.object({ campaignId: z.uuid() });
