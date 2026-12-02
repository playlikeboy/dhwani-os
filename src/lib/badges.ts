export const BADGE_ICONS = ["crown", "shield", "award", "star", "music", "mic", "wrench", "sparkles"] as const;
export type BadgeIconKey = (typeof BADGE_ICONS)[number];

export const BADGE_ICON_LABELS: Record<BadgeIconKey, string> = {
  crown: "Crown",
  shield: "Shield",
  award: "Award",
  star: "Star",
  music: "Music",
  mic: "Mic",
  wrench: "Tech",
  sparkles: "Stage",
};

export const BADGE_TONES = ["coral", "amber", "lime", "sage", "neutral", "ink"] as const;
export type BadgeToneKey = (typeof BADGE_TONES)[number];

export const BADGE_TONE_LABELS: Record<BadgeToneKey, string> = {
  coral: "Coral",
  amber: "Amber",
  lime: "Lime",
  sage: "Sage",
  neutral: "Stone",
  ink: "Ink",
};

export const DEFAULT_CLUB_BADGES: Array<{
  name: string;
  slug: string;
  description: string;
  icon: BadgeIconKey;
  tone: BadgeToneKey;
  sortOrder: number;
}> = [
  { name: "President", slug: "president", description: "Club President", icon: "crown", tone: "coral", sortOrder: 10 },
  { name: "Vice President", slug: "vice-president", description: "Club Vice President", icon: "crown", tone: "amber", sortOrder: 20 },
  { name: "General Secretary", slug: "general-secretary", description: "Club General Secretary", icon: "shield", tone: "lime", sortOrder: 30 },
  { name: "Joint Secretary", slug: "joint-secretary", description: "Club Joint Secretary", icon: "shield", tone: "sage", sortOrder: 40 },
  { name: "Treasurer", slug: "treasurer", description: "Club Treasurer", icon: "award", tone: "amber", sortOrder: 50 },
  { name: "Technical & Sound Lead", slug: "tech-sound-lead", description: "Audio, PA & room gear lead", icon: "wrench", tone: "neutral", sortOrder: 60 },
  { name: "Events & Stage Head", slug: "events-stage-head", description: "Live shows, NAAD & stage head", icon: "sparkles", tone: "coral", sortOrder: 70 },
  { name: "Core Coordinator", slug: "core-coordinator", description: "Core society coordinator", icon: "star", tone: "sage", sortOrder: 80 },
  { name: "Mentor", slug: "mentor", description: "Senior mentor & guide", icon: "music", tone: "neutral", sortOrder: 90 },
];
