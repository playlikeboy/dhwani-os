/** Server-only environment access. Never import this from a client component. */
const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const env = {
  get appUrl() {
    return (process.env.BETTER_AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  },
  get superAdminEmails() {
    return list(process.env.SUPER_ADMIN_EMAILS);
  },
  get allowedEmailDomains() {
    return list(process.env.ALLOWED_EMAIL_DOMAINS);
  },
  get googleConfigured() {
    return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  },
  /** Password login for seeded demo accounts. Hard-disabled in production builds. */
  get devLogin() {
    return process.env.NODE_ENV !== "production" && process.env.ENABLE_DEV_LOGIN === "true";
  },
  get cronSecret() {
    return process.env.CRON_SECRET ?? "";
  },
};
