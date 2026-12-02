import type { Metadata } from "next";
import { db } from "@/db";
import { CreateBandForm } from "@/components/bands/create-band-form";
import { PageHeader } from "@/components/ui/primitives";
import { getSettings } from "@/server/settings";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Start a band" };

export default async function CreateBandPage() {
  const actor = await requireMember();
  const settings = await getSettings(db);
  return (
    <div>
      <PageHeader
        eyebrow="// new band · side a"
        title="Start a band"
        description="Name it, pick your sound, bring your founders. You can recruit the rest later."
      />
      <CreateBandForm
        me={{ userId: actor.userId, displayName: actor.displayName, avatarUrl: actor.image }}
        requiresApproval={settings.bands.requireApproval}
      />
    </div>
  );
}
