import type { Metadata } from "next";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { ChevronRight, UserRound } from "lucide-react";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { getPreferences, hasPushSubscription } from "@/server/services/notifications";
import { requireMember } from "@/server/session";
import { Card, PageHeader } from "@/components/ui/primitives";
import {
  NotificationPrefsPanel,
  PrivacyPanel,
  PushPanel,
  SoundPanel,
  ThemePanel,
} from "@/components/notifications/settings-panels";
import { InstallButton } from "@/components/pwa/install";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { DhwaniLogo } from "@/components/music/art";

export const metadata: Metadata = { title: "Settings" };

function Section({ id, eyebrow, title, children }: { id?: string; eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <p className="label-mono mb-1">{eyebrow}</p>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <Card className="p-4 sm:p-5">{children}</Card>
    </section>
  );
}

export default async function SettingsPage() {
  const actor = await requireMember();
  const [prefs, subscribed, [profile]] = await Promise.all([
    getPreferences(db, actor.userId),
    hasPushSubscription(db, actor.userId),
    db
      .select({ visibility: userProfiles.visibility, showUpcomingSessions: userProfiles.showUpcomingSessions })
      .from(userProfiles)
      .where(eq(userProfiles.userId, actor.userId)),
  ]);
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <PageHeader eyebrow="// mixing desk" title="Settings" description="Tune Dhwani to how you like to play." />

      <Link href="/profile" className="card flex items-center gap-3 p-4 transition-colors hover:bg-surface-2">
        <span className="flex size-10 items-center justify-center rounded-xl bg-surface-2">
          <UserRound className="size-5" />
        </span>
        <span className="flex-1">
          <span className="block text-sm font-semibold">Edit profile</span>
          <span className="text-xs text-ink-3">Roles, instruments, genres, college details</span>
        </span>
        <ChevronRight className="size-4 text-ink-3" />
      </Link>

      <Section id="notifications" eyebrow="// signal routing" title="Notifications">
        <PushPanel vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null} subscribed={subscribed && prefs.push} />
        <div className="my-4 h-px bg-line" />
        <NotificationPrefsPanel initial={prefs} />
      </Section>

      <Section eyebrow="// monitor mix" title="Sound & feel">
        <SoundPanel />
        <div className="my-4 h-px bg-line" />
        <ThemePanel />
      </Section>

      <Section eyebrow="// green room" title="Privacy">
        <PrivacyPanel
          initial={{ visibility: profile?.visibility ?? "members", showUpcomingSessions: profile?.showUpcomingSessions ?? true }}
        />
      </Section>

      <Section eyebrow="// take it with you" title="App">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <DhwaniLogo size={44} />
            <div>
              <p className="text-sm font-semibold">Dhwani on your home screen</p>
              <p className="text-xs text-ink-3">Full-screen, instant launch, push reminders.</p>
            </div>
          </div>
          <InstallButton variant="primary" />
        </div>
      </Section>

      <div className="flex items-center justify-between rounded-2xl border border-dashed border-line-strong p-4">
        <p className="text-sm text-ink-3">Signed in as {actor.email}</p>
        <SignOutButton />
      </div>
    </div>
  );
}
