import { NextResponse } from "next/server";
import { db } from "@/db";
import { getActor } from "@/server/session";
import { getNotificationSummary } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

/** Bell data for the signed-in user: unread count + latest notifications. Never cached. */
export async function GET() {
  const actor = await getActor();
  if (!actor) return NextResponse.json({ error: "unauthenticated" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const summary = await getNotificationSummary(db, actor.userId);
  return NextResponse.json(summary, { headers: { "Cache-Control": "private, no-store" } });
}
