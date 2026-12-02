import { createHash, randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { emailOTP, magicLink } from "better-auth/plugins";
import { sendMagicLinkEmail, sendOtpEmail } from "@/server/email/otp";
import { and, eq, ne } from "drizzle-orm";

/** email → user id of accounts that were unverified when an OTP sign-in started. */
const unverifiedAtOtp = new Map<string, string>();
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
  // Passwords are hashed by Better Auth (scrypt, per-password salt) — never stored in plain text.
  emailAndPassword: {
    enabled: env.emailPassword || env.devLogin,
    autoSignIn: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: false,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // No cookie cache: every request re-reads the session row, so revoking a session
    // (member removed) is effective immediately.
  },
  account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
  advanced: { cookiePrefix: "dhwani", useSecureCookies: env.appUrl.startsWith("https://") },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 300, max: 8 },
      "/sign-up/email": { window: 3600, max: 5 },
      "/email-otp/send-verification-otp": { window: 600, max: 4 },
      "/sign-in/email-otp": { window: 600, max: 8 },
      "/sign-in/magic-link": { window: 600, max: 4 },
      "/magic-link/verify": { window: 600, max: 12 },
    },
  },
  databaseHooks: {
    account: {
      create: {
        /**
         * Anti account-pre-hijacking: if someone registered a password for this email before
         * its real owner signed in with Google, the Google sign-in proves ownership — so any
         * pre-existing password on the account is discarded. The owner can set a new one.
         */
        after: async (account) => {
          if (account.providerId !== "google") return;
          await db
            .delete(schema.accounts)
            .where(and(eq(schema.accounts.userId, account.userId), eq(schema.accounts.providerId, "credential")));
        },
      },
    },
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
  hooks: {
    /**
     * Anti account-pre-hijacking for OTP: a password registered for an address that was
     * never verified is discarded once the real owner proves the inbox with a valid code.
     * `before` notes unverified accounts; `after` acts only if the sign-in succeeded.
     */
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email-otp") return;
      const email = String((ctx.body as { email?: string } | undefined)?.email ?? "").toLowerCase();
      if (!email) return;
      const [u] = await db.select({ id: schema.users.id, verified: schema.users.emailVerified }).from(schema.users).where(eq(schema.users.email, email));
      if (u && !u.verified) unverifiedAtOtp.set(email, u.id);
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-in/email-otp") return;
      const email = String((ctx.body as { email?: string } | undefined)?.email ?? "").toLowerCase();
      const userId = unverifiedAtOtp.get(email);
      unverifiedAtOtp.delete(email);
      const session = ctx.context.newSession;
      if (!userId || !session || session.user.id !== userId) return;
      await db.delete(schema.accounts).where(and(eq(schema.accounts.userId, userId), eq(schema.accounts.providerId, "credential")));
      await db
        .delete(schema.sessions)
        .where(and(eq(schema.sessions.userId, userId), ne(schema.sessions.id, session.session.id)));
    }),
  },
  plugins: [
    // Passwordless sign-in: 6-digit code + direct magic link in the same email.
    // Tokens and codes are stored hashed, expire in 10 minutes.
    magicLink({
      expiresIn: 600,
      storeToken: "hashed",
      sendMagicLink: async ({ email, url }) => {
        await sendMagicLinkEmail(email, url);
      },
    }),
    emailOTP({
      otpLength: 6,
      expiresIn: 600,
      allowedAttempts: 3,
      storeOTP: "hashed",
      sendVerificationOTP: async ({ email, otp, type }, ctx) => {
        let magicUrl: string | undefined;
        if (type === "sign-in" && ctx) {
          const token = randomBytes(24).toString("base64url");
          const storedToken = createHash("sha256").update(token).digest("base64url");
          const created = await ctx.context.internalAdapter
            .createVerificationValue({
              identifier: `magic-link:${storedToken}`,
              value: JSON.stringify({ type: "magic-link", email: email.toLowerCase() }),
              expiresAt: new Date(Date.now() + 600_000),
            })
            .catch(() => null);
          if (created) {
            const realBaseURL = new URL(ctx.context.baseURL);
            const pathname = realBaseURL.pathname === "/" ? "" : realBaseURL.pathname;
            const basePath = pathname ? "" : ctx.context.options.basePath || "";
            const url = new URL(`${pathname}${basePath}/magic-link/verify`, realBaseURL.origin);
            url.searchParams.set("token", token);
            url.searchParams.set("callbackURL", "/auth/callback");
            url.searchParams.set("errorCallbackURL", "/login?error=magic");
            magicUrl = url.toString();
          }
        }
        await sendOtpEmail(email, otp, type, magicUrl);
      },
    }),
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
