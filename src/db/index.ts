import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/**
 * node-postgres works against Neon (pooled endpoint) and plain Postgres alike, and
 * supports interactive transactions — which the booking engine needs.
 */
const globalForDb = globalThis as unknown as { __dhwaniPool?: Pool };

function createPool() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return new Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 5), idleTimeoutMillis: 10_000 });
}

export const pool = globalForDb.__dhwaniPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalForDb.__dhwaniPool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });
export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;
export { schema };
