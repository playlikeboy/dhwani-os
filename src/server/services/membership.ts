import { eq } from "drizzle-orm";
import type { DB, Executor } from "@/db";
import { clubMemberships, notificationPreferences, userProfiles, users } from "@/db/schema";
import { env } from "@/lib/env";
import { privacySchema, profileSchema } from "@/lib/validation/profile";
import { audit } from "../audit";
import { conflict, invalid, notFound, pgCode, pgConstraint } from "../errors";
import { notify, usersWithPermission } from "../notify";
import { getSettings } from "../settings";

const isBootstrapEmail = (email: string) => env.superAdminEmails.includes(email.toLowerCase());

/**
 * Safe first-admin bootstrap: an email listed in SUPER_ADMIN_EMAILS (server env) becomes
 * an active super admin once it has a membership row. Requires a provider-verified email,
 * so the password-based dev login can never be used to claim it.
 */
export async function syncBootstrapAdmin(db: Executor, userId: string): Promise<void> {
  if (env.superAdminEmails.length === 0) return;
  const [u] = await db
    .select({
      email: users.email,
      verified: users.emailVerified,
      status: clubMemberships.status,
      role: clubMemberships.role,
    })
    .from(users)
    .innerJoin(clubMemberships, eq(clubMemberships.userId, users.id))
    .where(eq(users.id, userId));
  if (!u || !u.verified || !isBootstrapEmail(u.email)) return;
  if (u.role === "super_admin" && u.status === "active") return;
  await db
    .update(clubMemberships)
    .set({ role: "super_admin", status: "active", decidedAt: new Date(), joinedAt: new Date() })
    .where(eq(clubMemberships.userId, userId));
  await audit(db, {
    actorId: null,
    action: "membership.bootstrap_super_admin",
    entityType: "user",
    entityId: userId,
    metadata: { email: u.email, via: "SUPER_ADMIN_EMAILS" },
  });
}

/** Translate the roll-number unique index into a field error. */
async function guardRollNo<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (pgCode(err) === "23505" && pgConstraint(err) === "user_profiles_roll_no_unique") {
      throw invalid("That roll number is already registered.", { rollNo: "Already registered to another member" });
    }
    throw err;
  }
}

/** Create the profile + membership application for a freshly signed-in Google user. */
export async function completeOnboarding(db: DB, userId: string, input: unknown) {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
    throw invalid("Please check the highlighted fields.", fields);
  }
  const data = parsed.data;
  return guardRollNo(() => db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    if (!user) throw notFound("Account");
    const [existing] = await tx.select().from(clubMemberships).where(eq(clubMemberships.userId, userId));
    if (existing) throw conflict("You have already completed onboarding.");

    const settings = await getSettings(tx);
    const bootstrap = user.emailVerified && isBootstrapEmail(user.email);
    const autoApprove = bootstrap || !settings.membership.requireApproval;
    const now = new Date();

    await tx.insert(userProfiles).values({
      userId,
      fullName: data.fullName,
      displayName: data.displayName,
      avatarUrl: user.image,
      collegeEmail: data.collegeEmail || null,
      rollNo: data.rollNo,
      entryYear: data.entryYear,
      academicYear: data.academicYear,
      department: data.department,
      primaryRole: data.primaryRole,
      secondaryRoles: data.secondaryRoles.filter((r) => r !== data.primaryRole),
      instruments: data.instruments,
      genres: data.genres,
      bio: data.bio || null,
      experienceLevel: data.experienceLevel,
      lookingForBand: data.lookingForBand,
    });
    await tx.insert(clubMemberships).values({
      userId,
      status: autoApprove ? "active" : "pending",
      role: bootstrap ? "super_admin" : "member",
      decidedAt: autoApprove ? now : null,
      joinedAt: autoApprove ? now : null,
      decisionReason: bootstrap ? "Bootstrap super admin" : null,
    });
    await tx.insert(notificationPreferences).values({ userId }).onConflictDoNothing();
    await audit(tx, {
      actorId: userId,
      action: bootstrap ? "membership.bootstrap_super_admin" : "membership.applied",
      entityType: "user",
      entityId: userId,
      metadata: { autoApproved: autoApprove },
    });
    if (!autoApprove) {
      await notify(tx, {
        userIds: await usersWithPermission(tx, "members.approve"),
        category: "admin",
        title: "New membership application",
        body: `${data.displayName} wants to join the club.`,
        href: "/admin/members?status=pending",
        dedupeKey: `membership-applied:${userId}`,
      });
    }
    return { status: autoApprove ? ("active" as const) : ("pending" as const) };
  }));
}

export async function updateProfile(db: DB, userId: string, input: unknown) {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
    throw invalid("Please check the highlighted fields.", fields);
  }
  const d = parsed.data;
  const res = await guardRollNo(() => db
    .update(userProfiles)
    .set({
      fullName: d.fullName,
      displayName: d.displayName,
      collegeEmail: d.collegeEmail || null,
      rollNo: d.rollNo,
      entryYear: d.entryYear,
      academicYear: d.academicYear,
      department: d.department,
      primaryRole: d.primaryRole,
      secondaryRoles: d.secondaryRoles.filter((r) => r !== d.primaryRole),
      instruments: d.instruments,
      genres: d.genres,
      bio: d.bio || null,
      experienceLevel: d.experienceLevel,
      lookingForBand: d.lookingForBand,
    })
    .where(eq(userProfiles.userId, userId))
    .returning({ userId: userProfiles.userId }));
  if (res.length === 0) throw notFound("Profile");
}

export async function updatePrivacy(db: DB, userId: string, input: unknown) {
  const parsed = privacySchema.safeParse(input);
  if (!parsed.success) throw invalid("Invalid privacy settings.");
  await db.update(userProfiles).set(parsed.data).where(eq(userProfiles.userId, userId));
}
