import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { ProfileView } from "@/components/profile/profile-view";
import { parseRange } from "@/lib/contribution";
import { AppError } from "@/server/errors";
import { requireMember } from "@/server/session";
import { getMemberProfile } from "@/server/services/directory";
import { getMemberActivity } from "@/server/services/activity-stats";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await requireMember();
  const range = parseRange((await searchParams).range);
  try {
    const [profile, activity] = await Promise.all([
      getMemberProfile(db, actor, actor.userId),
      getMemberActivity(db, actor.userId, { range }),
    ]);
    return <ProfileView profile={profile} activity={activity} range={range} />;
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") {
      if (!actor.hasProfile) redirect("/onboarding");
      notFound();
    }
    throw err;
  }
}
