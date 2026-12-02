import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { ProfileView } from "@/components/profile/profile-view";
import { parseRange } from "@/components/activity/range-tabs";
import { AppError } from "@/server/errors";
import { requireMember } from "@/server/session";
import { getMemberProfile } from "@/server/services/directory";
import { getMemberActivity } from "@/server/services/activity-stats";

export const metadata: Metadata = { title: "Musician" };

export default async function MemberProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const actor = await requireMember();
  const { id } = await params;
  if (id === actor.userId) redirect("/profile");
  const range = parseRange((await searchParams).range);
  try {
    const [profile, activity] = await Promise.all([
      getMemberProfile(db, actor, id),
      getMemberActivity(db, id, { range }),
    ]);
    return (
      <ProfileView
        profile={profile}
        activity={activity}
        range={range}
        adminHref={actor.permissions.has("members.view") ? `/admin/members/${id}` : null}
      />
    );
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) notFound();
    throw err;
  }
}
