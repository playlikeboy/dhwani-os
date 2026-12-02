import type { Metadata } from "next";
import { db } from "@/db";
import { ProfileView } from "@/components/profile/profile-view";
import { parseRange } from "@/components/activity/range-tabs";
import { requireMember } from "@/server/session";
import { getMemberProfile } from "@/server/services/directory";
import { getMemberActivity } from "@/server/services/activity-stats";

export const metadata: Metadata = { title: "My profile" };

export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const actor = await requireMember();
  const range = parseRange((await searchParams).range);
  const [profile, activity] = await Promise.all([
    getMemberProfile(db, actor, actor.userId),
    getMemberActivity(db, actor.userId, { range }),
  ]);
  return <ProfileView profile={profile} activity={activity} range={range} />;
}
