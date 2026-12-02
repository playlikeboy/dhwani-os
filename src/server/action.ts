import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { db } from "@/db";
import type { Actor } from "./actor";
import { deliverPending } from "./deliver";
import { AppError, type ActionResult } from "./errors";
import { rateLimit } from "./rate-limit";
import { getActor } from "./session";

type Options = {
  /** Paths to revalidate on success. */
  revalidate?: string[];
  /** Rate limit bucket: `${name}:${userId}` may run `limit` times per `windowSeconds`. */
  limit?: { name: string; max: number; windowSeconds: number };
  message?: string;
};

/**
 * Wrapper for every server action: authenticates, rate limits, runs the service call,
 * and converts failures into a serialisable result. Authorization itself lives in the
 * services (they receive the freshly loaded Actor), so it cannot be bypassed by calling
 * an action directly.
 */
export async function run<T>(fn: (actor: Actor) => Promise<T>, opts: Options = {}): Promise<ActionResult<T>> {
  try {
    const actor = await getActor();
    if (!actor) throw new AppError("UNAUTHENTICATED", "Please sign in again.");
    if (opts.limit) await rateLimit(db, `${opts.limit.name}:${actor.userId}`, opts.limit.max, opts.limit.windowSeconds);
    const data = await fn(actor);
    for (const p of opts.revalidate ?? []) revalidatePath(p, "layout");
    // Send any push/email the action queued, after the response is on its way.
    after(() => deliverPending(db));
    return { ok: true, data, message: opts.message };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message, code: err.code, fields: err.fields };
    console.error("[action] unexpected error", err);
    return { ok: false, error: "Something went wrong on our side. Please try again.", code: "INTERNAL" };
  }
}
