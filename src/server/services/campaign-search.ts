import { sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { assertCan, type Actor } from "../actor";

/** Members an admin can pick as campaign recipients (active, not suspended). Names only + batch. */
export async function searchEligibleMembers(db: Executor, actor: Actor, query: string) {
  assertCan(actor, "communications.send");
  const q = query.trim().slice(0, 60);
  const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const rows = await db.execute<{ id: string; name: string; image: string | null; entry_year: number | null }>(sql`
    SELECT u.id, coalesce(up.display_name, u.name) AS name, coalesce(up.avatar_url, u.image) AS image, up.entry_year
    FROM club_memberships cm
    JOIN users u ON u.id = cm.user_id
    LEFT JOIN user_profiles up ON up.user_id = u.id
    WHERE cm.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM moderation_actions ma WHERE ma.user_id = cm.user_id AND ma.type IN ('suspension','removal')
          AND ma.reversed_at IS NULL AND ma.starts_at <= now() + interval '2 minutes' AND (ma.ends_at IS NULL OR ma.ends_at > now()))
      AND (${q} = '' OR coalesce(up.display_name, u.name) ILIKE ${like} OR up.full_name ILIKE ${like})
    ORDER BY name
    LIMIT 12
  `);
  return rows.rows.map((r) => ({ id: r.id, name: r.name, image: r.image, entryYear: r.entry_year }));
}
