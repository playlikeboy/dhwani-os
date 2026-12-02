import "server-only";
import type { Executor } from "@/db";
import { flushEmailQueue } from "./email/outbox";
import { flushPushQueue } from "./push";

/**
 * Deliver everything that business transactions queued (push + email). Called via
 * `after()` once a server action's response is sent, and by /api/cron as a backstop.
 * Claims rows with SKIP LOCKED, so concurrent runs never double-send. Never throws.
 */
export async function deliverPending(db: Executor) {
  const [push, email] = await Promise.all([
    flushPushQueue(db).catch((e) => (console.error("[deliver] push", e), null)),
    flushEmailQueue(db).catch((e) => (console.error("[deliver] email", e), null)),
  ]);
  return { push, email };
}
