import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "@/db";
import { clubMemberships, notificationPreferences, rooms, userProfiles, users } from "@/db/schema";
import type { ClubRole } from "@/lib/permissions";
import type { MusicalRole } from "@/lib/constants";
import { loadActor, type Actor } from "@/server/actor";
import { ensureBaseline } from "@/server/baseline";

export { db };

let migrated = false;

/** Migrate once per process, then wipe every table and re-create reference data. */
export async function resetDb() {
  if (!pool.options.connectionString?.includes("dhwani_test") && !process.env.TEST_DATABASE_URL) {
    throw new Error("Refusing to reset a non-test database");
  }
  if (!migrated) {
    await migrate(db, { migrationsFolder: "./drizzle" });
    migrated = true;
  }
  const tables = await db.execute<{ tablename: string }>(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  const names = tables.rows.map((r) => `"${r.tablename}"`).join(", ");
  await db.execute(sql.raw(`TRUNCATE ${names} RESTART IDENTITY CASCADE`));
  await ensureBaseline(db);
}

export async function closeDb() {
  await pool.end();
}

type MemberOpts = {
  name?: string;
  email?: string;
  role?: ClubRole;
  status?: "pending" | "active" | "rejected" | "removed";
  primaryRole?: MusicalRole;
  genres?: string[];
  verified?: boolean;
  /** Skip profile + membership: a signed-in user who has not onboarded. */
  bare?: boolean;
};

export async function createUser(opts: MemberOpts = {}): Promise<string> {
  const id = randomUUID();
  const name = opts.name ?? `Member ${id.slice(0, 5)}`;
  await db.insert(users).values({
    id,
    name,
    email: opts.email ?? `${id.slice(0, 8)}@dhwani.test`,
    emailVerified: opts.verified ?? true,
  });
  if (opts.bare) return id;
  await db.insert(userProfiles).values({
    userId: id,
    fullName: name,
    displayName: name,
    academicYear: 2,
    department: "Computer Science & Engineering",
    primaryRole: opts.primaryRole ?? "guitarist",
    genres: opts.genres ?? ["Rock"],
    instruments: [],
  });
  const status = opts.status ?? "active";
  await db.insert(clubMemberships).values({
    userId: id,
    status,
    role: opts.role ?? "member",
    joinedAt: status === "active" ? new Date() : null,
  });
  await db.insert(notificationPreferences).values({ userId: id });
  return id;
}

export async function actorFor(userId: string, now = new Date()): Promise<Actor> {
  const actor = await loadActor(db, userId, now);
  if (!actor) throw new Error("actor not found");
  return actor;
}

/** Create a member and return its freshly loaded Actor. */
export async function member(opts: MemberOpts = {}): Promise<Actor> {
  return actorFor(await createUser(opts));
}

export async function defaultRoom() {
  const [room] = await db.select().from(rooms).limit(1);
  if (!room) throw new Error("no room");
  return room;
}
