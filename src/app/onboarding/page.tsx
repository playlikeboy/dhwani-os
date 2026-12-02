import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { DhwaniLogo, FloatingNotes } from "@/components/music/art";
import { requireSignedIn } from "@/server/session";

export const metadata: Metadata = { title: "Set up your profile" };

export default async function OnboardingPage() {
  const actor = await requireSignedIn();
  if (actor.state !== "onboarding") redirect(actor.state === "active" ? "/dashboard" : "/pending-approval");
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-xl flex-col px-5 pb-6 pt-8 sm:pt-14">
      <FloatingNotes className="pointer-events-none absolute right-0 top-4 w-40 text-lime-text/40" />
      <div className="mb-8 flex items-center gap-2.5">
        <DhwaniLogo size={34} />
        <span className="font-display text-lg font-bold">Dhwani</span>
      </div>
      <OnboardingWizard defaults={{ name: actor.name, image: actor.image, email: actor.email }} />
    </main>
  );
}
