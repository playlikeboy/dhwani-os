import { eq } from "drizzle-orm";
import type { Executor } from "@/db";
import { clubSettings } from "@/db/schema";
import { settingsSchema, type Settings, type SettingsSection } from "@/lib/settings-schema";
import { audit } from "./audit";
import { invalid } from "./errors";

export async function getSettings(db: Executor): Promise<Settings> {
  const rows = await db.select().from(clubSettings);
  const raw: Record<string, unknown> = {};
  for (const r of rows) raw[r.key] = r.value;
  const parsed = settingsSchema.safeParse(raw);
  // A malformed stored section must never take the app down: fall back per section.
  if (parsed.success) return parsed.data;
  const fallback: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const shape = settingsSchema.shape[k as SettingsSection];
    if (shape && shape.safeParse(v).success) fallback[k] = v;
  }
  return settingsSchema.parse(fallback);
}

export async function updateSettingsSection<S extends SettingsSection>(
  db: Executor,
  actorId: string,
  section: S,
  value: unknown,
) {
  const shape = settingsSchema.shape[section];
  const parsed = shape.safeParse(value);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? "Invalid settings");
  if (section === "booking") {
    const b = parsed.data as Settings["booking"];
    if (b.minDurationMinutes > b.maxDurationMinutes) throw invalid("Minimum duration exceeds maximum duration.");
    if (b.defaultDurationMinutes > b.maxDurationMinutes) throw invalid("Default duration exceeds maximum duration.");
  }
  const before = await db.select().from(clubSettings).where(eq(clubSettings.key, section));
  await db
    .insert(clubSettings)
    .values({ key: section, value: parsed.data, updatedBy: actorId })
    .onConflictDoUpdate({ target: clubSettings.key, set: { value: parsed.data, updatedBy: actorId, updatedAt: new Date() } });
  await audit(db, {
    actorId,
    action: "settings.update",
    entityType: "settings",
    entityId: section,
    metadata: { before: before[0]?.value ?? null, after: parsed.data },
  });
  return parsed.data as Settings[S];
}
