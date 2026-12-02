import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { permissions, rolePermissions, roomAvailability, rooms } from "@/db/schema";
import { DEFAULT_WEEKLY_WINDOWS } from "@/lib/availability";
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, type ClubRole } from "@/lib/permissions";

export const newCheckInCode = () => randomBytes(9).toString("base64url");

/**
 * Idempotent reference data every deployment needs: permission catalogue, default
 * role → permission mapping, and the music room with its default weekly schedule.
 * Safe to run on every deploy; never overwrites admin customisations.
 */
export async function ensureBaseline(db: Executor): Promise<void> {
  await db
    .insert(permissions)
    .values(Object.entries(PERMISSIONS).map(([key, description]) => ({ key, description })))
    .onConflictDoUpdate({ target: permissions.key, set: { description: sql`excluded.description` } });

  const [{ n: mapped } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(rolePermissions);
  if (mapped === 0) {
    const rows = (Object.entries(DEFAULT_ROLE_PERMISSIONS) as [ClubRole, string[]][]).flatMap(([role, keys]) =>
      keys.map((permissionKey) => ({ role, permissionKey })),
    );
    if (rows.length) await db.insert(rolePermissions).values(rows).onConflictDoNothing();
  }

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
}
