import { db } from "@/db";
import { parsePeriodFilter } from "@/lib/periods";
import { localDateOf } from "@/lib/time";
import { AppError } from "@/server/errors";
import { exportActivityCsv, exportBookingsCsv, exportMembersCsv, periodFor } from "@/server/services/analytics";
import { getActor } from "@/server/session";

const EXPORTERS = {
  bookings: exportBookingsCsv,
  members: exportMembersCsv,
  activity: exportActivityCsv,
} as const;

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const exporter = EXPORTERS[kind as keyof typeof EXPORTERS];
  if (!exporter) return new Response("Not found", { status: 404 });
  const actor = await getActor();
  if (!actor) return new Response("Sign in required", { status: 401 });
  // Non-admins get a 404, like the rest of the admin area.
  if (actor.state !== "active" || !actor.permissions.has("analytics.view")) return new Response("Not found", { status: 404 });
  try {
    const url = new URL(request.url);
    const filter = parsePeriodFilter(
      { period: url.searchParams.get("period"), from: url.searchParams.get("from"), to: url.searchParams.get("to") },
      "month",
    );
    const period = await periodFor(db, filter);
    const csv = await exporter(db, actor, period);
    const name = `dhwani-${kind}-${filter.kind}-${localDateOf(new Date())}.csv`;
    // BOM so Excel opens UTF-8 (names with diacritics) correctly.
    return new Response(`﻿${csv}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof AppError) return new Response(err.message, { status: err.status });
    console.error("[analytics export]", err);
    return new Response("Export failed", { status: 500 });
  }
}
