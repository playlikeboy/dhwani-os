/**
 * Promote an existing, onboarded user to an admin role.
 *
 *   pnpm admin:bootstrap someone@example.com                 → super_admin
 *   pnpm admin:bootstrap someone@example.com --role admin
 *
 * There is no HTTP endpoint for this on purpose: the security boundary is direct access to
 * DATABASE_URL (i.e. the deployment's secrets). The person must already have signed in with
 * Google and finished onboarding, so the account's email has been verified by the provider.
 */
import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db";
import { auditLogs, clubMemberships, userProfiles, users } from "../src/db/schema";
import { ensureBaseline } from "../src/server/baseline";

const ROLES = ["admin", "super_admin"] as const;
type Role = (typeof ROLES)[number];

function parseArgs(argv: string[]): { email: string; role: Role } {
  let email: string | undefined;
  let role: Role = "super_admin";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--role") {
      const value = argv[++i];
      if (!ROLES.includes(value as Role)) throw new Error(`--role must be one of: ${ROLES.join(", ")}`);
      role = value as Role;
    } else if (a.startsWith("--role=")) {
      const value = a.slice(7);
      if (!ROLES.includes(value as Role)) throw new Error(`--role must be one of: ${ROLES.join(", ")}`);
      role = value as Role;
    } else if (a.startsWith("-")) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!email) {
      email = a.trim().toLowerCase();
    } else {
      throw new Error("Pass exactly one email address.");
    }
  }
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error("Usage: pnpm admin:bootstrap <email> [--role admin|super_admin]");
  }
  return { email, role };
}

async function main() {
  const { email, role } = parseArgs(process.argv.slice(2));
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  await ensureBaseline(db);

  const result = await db.transaction(async (tx) => {
    const [user] = await tx
      .select({
        id: users.id,
        name: users.name,
        verified: users.emailVerified,
        profile: userProfiles.userId,
        status: clubMemberships.status,
        role: clubMemberships.role,
      })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .leftJoin(clubMemberships, eq(clubMemberships.userId, users.id))
      .where(sql`lower(${users.email}) = ${email}`)
      .for("update", { of: users });
    if (!user) {
      throw new Error(`No account with email ${email}. Ask them to sign in with Google first.`);
    }
    if (!user.profile || user.status === null) {
      throw new Error(`${email} has signed in but has not finished onboarding yet. Ask them to complete their profile first.`);
    }
    if (!user.verified) {
      throw new Error(`${email} does not have a provider-verified email; refusing to grant admin rights.`);
    }
    if (user.role === role && user.status === "active") return { changed: false as const, user };

    const now = new Date();
    await tx
      .update(clubMemberships)
      .set({ role, status: "active", decidedAt: now, joinedAt: sql`COALESCE(${clubMemberships.joinedAt}, ${now.toISOString()}::timestamptz)`, decisionReason: "Promoted via admin:bootstrap CLI" })
      .where(eq(clubMemberships.userId, user.id));
    await tx.insert(auditLogs).values({
      actorId: null,
      action: "membership.cli_bootstrap",
      entityType: "user",
      entityId: user.id,
      metadata: { email, role, previousRole: user.role, previousStatus: user.status, via: "scripts/bootstrap-admin.ts" },
    });
    return { changed: true as const, user };
  });

  if (result.changed) {
    console.log(`✓ ${result.user.name} <${email}> is now an active ${role} (was ${result.user.status} ${result.user.role}).`);
  } else {
    console.log(`✓ ${result.user.name} <${email}> is already an active ${role}. Nothing changed.`);
  }
}

main()
  .catch((err) => {
    console.error(`✗ ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
