import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { deliverPending } from "@/server/deliver";
import { runAnnouncementFanout } from "@/server/services/announcements";
import { runScheduledCampaigns } from "@/server/services/campaigns";
import { runMeetingReminders } from "@/server/services/meetings";
import { finalizePastBookings } from "@/server/services/bookings";
import { sendBookingReminders } from "@/server/services/notifications";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Periodic housekeeping (Vercel Cron / any scheduler):
 *   - finalise ended bookings (completed / no-show / expired)
 *   - create due booking reminders
 *   - deliver queued web-push notifications
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const out: Record<string, unknown> = {};
  try {
    out.finalized = await finalizePastBookings(db);
  } catch (e) {
    console.error("[cron] finalize failed", e);
    out.finalized = { error: true };
  }
  try {
    out.reminders = await sendBookingReminders(db);
  } catch (e) {
    console.error("[cron] reminders failed", e);
    out.reminders = { error: true };
  }
  const now = new Date();
  for (const [name, job] of [
    ["announcements", () => runAnnouncementFanout(db, now)],
    ["campaigns", () => runScheduledCampaigns(db, now)],
    ["meetingReminders", () => runMeetingReminders(db, now)],
  ] as const) {
    try {
      out[name] = await job();
    } catch (e) {
      console.error(`[cron] ${name} failed`, e);
      out[name] = { error: true };
    }
  }
  out.delivery = await deliverPending(db);
  return NextResponse.json({ ok: true, ranAt: new Date().toISOString(), ...out });
}
