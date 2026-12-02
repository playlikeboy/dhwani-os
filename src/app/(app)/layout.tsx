import { AppShell } from "@/components/shell/app-shell";
import { PushPrompt } from "@/components/notifications/push-prompt";
import { db } from "@/db";
import { getPreferences } from "@/server/services/notifications";
import { requireMember } from "@/server/session";
import { shellUserFor } from "@/server/shell";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireMember();
  const [user, prefs] = await Promise.all([shellUserFor(actor), getPreferences(db, actor.userId)]);
  return (
    <AppShell user={user} mode="member">
      {children}
      <PushPrompt vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null} serverPushEnabled={prefs.push} />
    </AppShell>
  );
}
