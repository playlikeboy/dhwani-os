"use server";
import { db } from "@/db";
import { SETTINGS_SECTIONS, type SettingsSection } from "@/lib/settings-schema";
import { run } from "../action";
import { assertCan } from "../actor";
import { invalid } from "../errors";
import { updateSettingsSection } from "../settings";

export async function updateSettingsAction(section: SettingsSection, value: unknown) {
  return run(
    async (actor) => {
      assertCan(actor, "settings.manage");
      if (!SETTINGS_SECTIONS.includes(section)) throw invalid("Unknown settings section.");
      return updateSettingsSection(db, actor.userId, section, value);
    },
    { revalidate: ["/"], message: "Settings saved", limit: { name: "settings", max: 60, windowSeconds: 600 } },
  );
}
