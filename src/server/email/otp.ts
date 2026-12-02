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
 * Deliver a one-time sign-in code immediately (codes can't wait for the queue) and
 * record the attempt in the email log. The code itself is never logged or stored here.
 */
export async function sendOtpEmail(email: string, otp: string, type: keyof typeof PURPOSE) {
  const subject = `${otp} is your Dhwani OS code`;
  const payload = {
    eyebrow: "One-time code",
    title: `Your code to ${PURPOSE[type]}`,
    body: `Enter this code in Dhwani OS. It expires in **10 minutes** and works once.\n\n# ${otp.split("").join(" ")}\n\nIf you didn't ask for it, ignore this email — nobody can sign in without the code.`,
    footerNote: "You received this because someone entered this address on the Dhwani OS sign-in page.",
  };
  const { html, text } = renderEmail(payload);
  const key = `otp:${type}:${email.toLowerCase()}:${Date.now()}`;
  if (process.env.NODE_ENV !== "production" && process.env.ENABLE_DEV_LOGIN === "true") {
    console.info(`[otp] ${type} code for ${email}: ${otp}`);
  }
  const r = await sendEmailNow(email, subject, html, text, key);
  await db
    .insert(emailDeliveryLogs)
    .values({
      toEmail: email.toLowerCase(),
      subject: "Your Dhwani OS code", // never store the code
      template: `otp:${type}`,
      payload: { eyebrow: payload.eyebrow, title: payload.title, body: "(one-time code redacted)" },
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
    throw new Error("We couldn't send the code right now. Please try again in a minute.");
  }
}
