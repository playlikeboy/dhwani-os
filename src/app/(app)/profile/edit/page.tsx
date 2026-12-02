import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { userProfiles } from "@/db/schema";
import { PageHeader } from "@/components/ui/primitives";
import { ProfileForm } from "@/components/profile/profile-form";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Edit profile" };

export default async function EditProfilePage() {
  const actor = await requireMember();
  const [p] = await db.select().from(userProfiles).where(eq(userProfiles.userId, actor.userId));
  if (!p) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="// re-tune" title="Edit profile" description="Keep your sound up to date so the right people find you." />
      <ProfileForm
        image={actor.image}
        initial={{
          fullName: p.fullName,
          displayName: p.displayName,
          collegeEmail: p.collegeEmail ?? "",
          rollNo: p.rollNo ?? "",
          entryYear: p.entryYear ?? new Date().getFullYear() - 1,
          academicYear: p.academicYear ?? 1,
          department: p.department ?? "",
          primaryRole: p.primaryRole,
          secondaryRoles: p.secondaryRoles,
          instruments: p.instruments,
          genres: p.genres,
          bio: p.bio ?? "",
          experienceLevel: p.experienceLevel,
          lookingForBand: p.lookingForBand,
        }}
      />
    </div>
  );
}
