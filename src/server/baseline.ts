import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { clubBadges, clubKeys, permissions, rolePermissions, roomAvailability, roomOpenOverrides, rooms } from "@/db/schema";
import { DEFAULT_WEEKLY_WINDOWS } from "@/lib/availability";
import { DEFAULT_CLUB_BADGES } from "@/lib/badges";
import { BIT_MESRA_CALENDAR_2026_2027 } from "@/lib/bit-calendar";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, type ClubRole } from "@/lib/permissions";

export const newCheckInCode = () => randomBytes(9).toString("base64url");

/**
 * Idempotent reference data every deployment needs: permission catalogue, default
 * role → permission mapping, and the music room with its default weekly schedule.
 * Safe to run on every deploy; never overwrites admin customisations.
 */
export async function ensureBaseline(db: Executor): Promise<void> {
  const known = new Set((await db.select({ key: permissions.key }).from(permissions)).map((r) => r.key));
  await db
    .insert(permissions)
    .values(Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })))
    .onConflictDoUpdate({ target: permissions.key, set: { description: sql`excluded.description` } });

  // Default role mappings are applied only to permissions this database has never seen,
  // so admins' later edits to the matrix are never overwritten.
  const rows = (Object.entries(DEFAULT_ROLE_PERMISSIONS) as [ClubRole, string[]][]).flatMap(([role, keys]) =>
    keys.filter((k) => !known.has(k)).map((permissionKey) => ({ role, permissionKey })),
  );
  if (rows.length) await db.insert(rolePermissions).values(rows).onConflictDoNothing();

  const [{ n: roomCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(rooms);
  if (roomCount === 0) {
    const [room] = await db
      .insert(rooms)
      .values({
        name: "Dhwani Music Room",
        slug: "music-room",
        description: "The club's jam room — drums, amps, keys and PA.",
        location: "Club Room, BIT Mesra",
        capacity: 12,
        checkInCode: newCheckInCode(),
      })
      .returning({ id: rooms.id });
    await db.insert(roomAvailability).values(DEFAULT_WEEKLY_WINDOWS.map((w) => ({ ...w, roomId: room!.id })));
  }

  // The main music room key is always present and shown in the app header.
  const [{ n: keyCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(clubKeys);
  if (keyCount === 0) {
    await db
      .insert(clubKeys)
      .values({ name: "Music room main key", slug: "music-room", description: "Main door key of the Dhwani music room", isPrimary: true })
      .onConflictDoNothing();
  }

  // Default office-bearer & club badges (seeded once; admins can edit, remove, or add more).
  const [{ n: badgeCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(clubBadges);
  if (badgeCount === 0) {
    await db.insert(clubBadges).values(DEFAULT_CLUB_BADGES).onConflictDoNothing();
  }

  // BIT Mesra holidays, campus events and vacations (including full Dec & 3-month summer vacation).
  try {
    const [{ n: overrideCount } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(roomOpenOverrides);
    if (overrideCount === 0) {
      const activeRooms = await db.select({ id: rooms.id }).from(rooms).where(eq(rooms.isActive, true));
      const seedRows = activeRooms.flatMap((r) =>
        BIT_MESRA_CALENDAR_2026_2027.map((entry) => ({
          roomId: r.id,
          startDate: entry.startDate,
          endDate: entry.endDate,
          kind: entry.kind,
          title: entry.title,
          startMinute: entry.startMinute,
          endMinute: entry.endMinute,
          isActive: true,
        })),
      );
      if (seedRows.length > 0) await db.insert(roomOpenOverrides).values(seedRows);
    }
  } catch (err) {
    // Allow app startup on DBs where migration 0008 hasn't been applied yet.
    const code = err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (code !== "42P01") throw err;
  }
}
