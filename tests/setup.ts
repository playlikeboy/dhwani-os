import "dotenv/config";

// Integration tests always run against a dedicated database, never the dev one.
const base = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
if (!process.env.TEST_DATABASE_URL) {
  const u = new URL(base);
  u.pathname = "/dhwani_test";
  process.env.DATABASE_URL = u.toString();
} else {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}
process.env.SUPER_ADMIN_EMAILS = "root@dhwani.test";
(process.env as Record<string, string>).NODE_ENV = "test";
