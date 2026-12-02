import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { SettingsForms } from "@/components/admin-settings/settings-form";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/primitives";
import { getSettings } from "@/server/settings";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Club settings" };

export default async function AdminSettingsPage() {
  await requireAdmin("settings.manage");
  const settings = await getSettings(db);
  return (
    <div>
      <PageHeader
        eyebrow="// mixing desk"
        title="Club settings"
        description="Every change is validated on the server and recorded in the audit log."
        actions={
          <Button asChild variant="outline">
            <Link href="/admin/rooms">Room schedule & blocks →</Link>
          </Button>
        }
      />
      <SettingsForms settings={settings} />
    </div>
  );
}
