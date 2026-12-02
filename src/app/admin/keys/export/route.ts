import { db } from "@/db";
import { toCsv } from "@/lib/csv";
import { localDateOf } from "@/lib/time";
import { exportMovements } from "@/server/services/keys";
import { getActor } from "@/server/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const actor = await getActor();
  if (!actor) return new Response("Sign in required", { status: 401 });
  if (actor.state !== "active" || !actor.permissions.has("keys.manage")) return new Response("Not found", { status: 404 });
  const rows = await exportMovements(db, actor);
  type Row = (typeof rows)[number];
  const cols = (Object.keys(rows[0] ?? { occurred_at: "" }) as Array<keyof Row>).map((k) => ({ header: String(k), value: k }));
  const csv = toCsv(rows, cols);
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="dhwani-key-history-${localDateOf(new Date())}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
