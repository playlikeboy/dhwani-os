import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { clubKeys, permissions, rolePermissions, roomAvailability, rooms } from "@/db/schema";
import { DEFAULT_WEEKLY_WINDOWS } from "@/lib/availability";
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
}
