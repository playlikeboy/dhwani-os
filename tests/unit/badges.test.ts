import { describe, expect, it } from "vitest";
import { DEFAULT_CLUB_BADGES } from "@/lib/badges";
import { assignBadgeSchema, createBadgeSchema } from "@/lib/validation/badges";
import { formatDay, formatRange, relativeTime } from "@/lib/time";

describe("club badges validation", () => {
  it("seeds standard office-bearer badges", () => {
    const slugs = DEFAULT_CLUB_BADGES.map((b) => b.slug);
    expect(slugs).toContain("president");
    expect(slugs).toContain("vice-president");
    expect(slugs).toContain("general-secretary");
    expect(slugs).toContain("joint-secretary");
  });

  it("validates custom badge creation", () => {
    const ok = createBadgeSchema.safeParse({
      name: "Acoustic Lead",
      description: "Leads acoustic jam nights",
      icon: "music",
      tone: "sage",
      sortOrder: 45,
    });
    expect(ok.success).toBe(true);

    const bad = createBadgeSchema.safeParse({ name: "A" });
    expect(bad.success).toBe(false);
  });

  it("validates badge assignment payload", () => {
    const ok = assignBadgeSchema.safeParse({
      userId: "user-123",
      badgeId: "550e8400-e29b-41d4-a716-446655440000",
      note: "2026–27",
    });
    expect(ok.success).toBe(true);
  });
});

describe("time helpers handle ISO strings safely", () => {
  it("formats both Date instances and ISO strings", () => {
    const d = new Date("2026-12-02T12:00:00.000Z");
    const iso = d.toISOString();
    expect(formatDay(iso)).toBe(formatDay(d));
    expect(formatRange(iso, new Date(d.getTime() + 3_600_000).toISOString())).toBe(
      formatRange(d, new Date(d.getTime() + 3_600_000)),
    );
    expect(relativeTime(iso, d)).toBe(relativeTime(d, d));
  });
});
