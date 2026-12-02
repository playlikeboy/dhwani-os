import { db } from "@/db";
import { emailDeliveryLogs } from "@/db/schema";
import { sendEmailNow } from "./outbox";
import { renderEmail } from "./template";

const PURPOSE = {
  "sign-in": "sign in",
  "email-verification": "verify your email",
  "forget-password": "reset your password",
  "change-email": "confirm your new email",
} as const;

/**
 * Deliver a one-time sign-in code (and optional direct magic link) immediately, and
 * record the attempt in the email log. Secrets (code / token URL) are never stored.
 */
export async function sendOtpEmail(email: string, otp: string, type: keyof typeof PURPOSE, magicUrl?: string) {
  const spacedOtp = otp.split("").join(" ");
  const hasMagic = Boolean(magicUrl && type === "sign-in");
  const subject = `${otp} is your Dhwani OS sign-in code`;
  const payload = {
    eyebrow: hasMagic ? "Sign in" : "One-time code",
    title: hasMagic ? "Sign in to Dhwani OS" : `Your code to ${PURPOSE[type]}`,
    body: hasMagic
      ? `Click the button below to sign in directly, or enter this 6-digit code in Dhwani OS. Both expire in **10 minutes** and work once.\n\n# ${spacedOtp}\n\nIf you didn't request this, you can safely ignore this email.`
      : `Enter this code in Dhwani OS. It expires in **10 minutes** and works once.\n\n# ${spacedOtp}\n\nIf you didn't ask for it, ignore this email — nobody can sign in without the code.`,
    ...(hasMagic && magicUrl ? { cta: { label: "Sign in directly", href: magicUrl } } : {}),
    footerNote: "You received this because someone entered this address on the Dhwani OS sign-in page.",
  };
  const { html, text } = renderEmail(payload);
  const key = `otp:${type}:${email.toLowerCase()}:${Date.now()}`;
  if (process.env.NODE_ENV !== "production" && process.env.ENABLE_DEV_LOGIN === "true") {
    console.info(`[otp] ${type} code for ${email}: ${otp}${magicUrl ? ` · magic link: ${magicUrl}` : ""}`);
  }
  const r = await sendEmailNow(email, subject, html, text, key);
  await db
    .insert(emailDeliveryLogs)
    .values({
      toEmail: email.toLowerCase(),
      subject: hasMagic ? "Sign in to Dhwani OS" : "Your Dhwani OS code", // never store the code
      template: `otp:${type}`,
      payload: {
        eyebrow: payload.eyebrow,
        title: payload.title,
        body: hasMagic ? "(one-time code and sign-in link redacted)" : "(one-time code redacted)",
      },
      dedupeKey: key,
      status: r.ok ? "sent" : "failed",
      attempts: 1,
      sentAt: r.ok ? new Date() : null,
      providerMessageId: r.ok ? r.id : null,
      lastError: r.ok ? null : r.error,
    })
    .catch((e) => console.error("[otp] log failed", e));
  if (!r.ok) {
    console.error("[otp] send failed", r.error);
    throw new Error("We couldn't send the sign-in email right now. Please try again in a minute.");
  }
}

/** Deliver a standalone magic-link email immediately and log without persisting the token URL. */
export async function sendMagicLinkEmail(email: string, magicUrl: string) {
  const subject = "Sign in to Dhwani OS";
  const payload = {
    eyebrow: "Magic link",
    title: "Sign in to Dhwani OS",
    body: "Click the button below to sign in directly. This link expires in **10 minutes** and works once.\n\nIf you didn't request this, you can safely ignore this email.",
    cta: { label: "Sign in directly", href: magicUrl },
    footerNote: "You received this because someone entered this address on the Dhwani OS sign-in page.",
  };
  const { html, text } = renderEmail(payload);
  const key = `magic:${email.toLowerCase()}:${Date.now()}`;
  if (process.env.NODE_ENV !== "production" && process.env.ENABLE_DEV_LOGIN === "true") {
    console.info(`[magic-link] for ${email}: ${magicUrl}`);
  }
  const r = await sendEmailNow(email, subject, html, text, key);
  await db
    .insert(emailDeliveryLogs)
    .values({
      toEmail: email.toLowerCase(),
      subject,
      template: "magic-link",
      payload: { eyebrow: payload.eyebrow, title: payload.title, body: "(sign-in link redacted)" },
      dedupeKey: key,
      status: r.ok ? "sent" : "failed",
      attempts: 1,
      sentAt: r.ok ? new Date() : null,
      providerMessageId: r.ok ? r.id : null,
      lastError: r.ok ? null : r.error,
    })
    .catch((e) => console.error("[magic-link] log failed", e));
  if (!r.ok) {
    console.error("[magic-link] send failed", r.error);
    throw new Error("We couldn't send the sign-in link right now. Please try again in a minute.");
  }
}
