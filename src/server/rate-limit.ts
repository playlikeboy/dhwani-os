import { sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { rateLimits } from "@/db/schema";
import { AppError } from "./errors";

/**
 * Fixed-window rate limit stored in Postgres (works across serverless instances).
 * Throws RATE_LIMITED when `limit` is exceeded within `windowSeconds`.
 */
export async function rateLimit(db: Executor, key: string, limit: number, windowSeconds: number): Promise<void> {
  const [row] = await db
    .insert(rateLimits)
    .values({ key, count: 1, resetAt: sql`now() + make_interval(secs => ${windowSeconds})` })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN 1 ELSE ${rateLimits.count} + 1 END`,
        resetAt: sql`CASE WHEN ${rateLimits.resetAt} <= now() THEN now() + make_interval(secs => ${windowSeconds}) ELSE ${rateLimits.resetAt} END`,
      },
    })
    .returning({ count: rateLimits.count });
  if ((row?.count ?? 0) > limit) {
    throw new AppError("RATE_LIMITED", "You're doing that too often. Please wait a moment and try again.");
  }
}
