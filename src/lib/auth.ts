import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { env } from "./env";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret && process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("BETTER_AUTH_SECRET must be set in production");
}

export const auth = betterAuth({
  appName: "Dhwani OS",
  baseURL: env.appUrl,
  secret: secret ?? "insecure-development-secret-change-me",
  trustedOrigins: [env.appUrl],
  database: drizzleAdapter(db, { provider: "pg", usePlural: true, schema }),
  socialProviders: env.googleConfigured
    ? {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID!,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
          prompt: "select_account",
        },
      }
    : {},
  emailAndPassword: { enabled: env.devLogin, autoSignIn: true, minPasswordLength: 8 },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request re-reads the session row, so revoking a session
    // (member removed) is effective immediately.
  },
  account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
  advanced: { cookiePrefix: "dhwani", useSecureCookies: env.appUrl.startsWith("https://") },
  rateLimit: { enabled: true, window: 60, max: 60 },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const domains = env.allowedEmailDomains;
          const email = user.email.toLowerCase();
          const domain = email.split("@")[1] ?? "";
          if (domains.length > 0 && !domains.includes(domain) && !env.superAdminEmails.includes(email)) {
            throw new APIError("FORBIDDEN", { message: "This email domain is not allowed to join Dhwani OS." });
          }
          return { data: user };
        },
      },
    },
  },
  plugins: [nextCookies()],
});

export type AuthSession = typeof auth.$Infer.Session;
