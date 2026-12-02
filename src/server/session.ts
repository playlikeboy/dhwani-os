import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db";
import { auth } from "@/lib/auth";
import type { Permission } from "@/lib/permissions";
import { loadActor, type Actor } from "./actor";
import { syncBootstrapAdmin } from "./services/membership";

/** Current actor, resolved from the session cookie and re-read from the DB once per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  await syncBootstrapAdmin(db, session.user.id);
  return loadActor(db, session.user.id);
});

/** Where a signed-in person in a given state belongs. */
export function homeFor(actor: Actor): string {
  switch (actor.state) {
    case "onboarding":
      return "/onboarding";
    case "active":
      return "/dashboard";
    default:
      return "/pending-approval";
  }
}

/** Page guard: only approved, non-suspended members get through. */
export async function requireMember(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  if (actor.state !== "active") redirect(homeFor(actor));
  return actor;
}

/** Page guard for the admin area. Non-admins get a 404 rather than a hint that it exists. */
export async function requireAdmin(permission?: Permission): Promise<Actor> {
  const actor = await requireMember();
  if (!actor.isAdmin) notFound();
  if (permission && !actor.permissions.has(permission)) notFound();
  return actor;
}

export async function requireSignedIn(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return actor;
}
