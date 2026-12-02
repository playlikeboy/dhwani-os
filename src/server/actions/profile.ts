"use server";
import { db } from "@/db";
import { run } from "../action";
import { completeOnboarding, updatePrivacy, updateProfile } from "../services/membership";

export async function completeOnboardingAction(input: unknown) {
  return run((actor) => completeOnboarding(db, actor.userId, input), {
    limit: { name: "onboarding", max: 10, windowSeconds: 600 },
    revalidate: ["/"],
  });
}

export async function updateProfileAction(input: unknown) {
  return run(
    async (actor) => {
      if (actor.state !== "active" && actor.state !== "pending") throw new Error("inactive");
      await updateProfile(db, actor.userId, input);
    },
    { limit: { name: "profile", max: 30, windowSeconds: 600 }, revalidate: ["/profile", "/members"], message: "Profile saved" },
  );
}

export async function updatePrivacyAction(input: unknown) {
  return run((actor) => updatePrivacy(db, actor.userId, input), { revalidate: ["/settings"], message: "Privacy updated" });
}
