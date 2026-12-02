import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const pool = new Pool({ connectionString: url, max: 1 });
const db = drizzle(pool);
await migrate(db, { migrationsFolder: "./drizzle" });
console.log("✓ migrations applied");
const { ensureBaseline } = await import("../src/server/baseline");
await ensureBaseline(db as never);
console.log("✓ baseline reference data ensured");
await pool.end();
