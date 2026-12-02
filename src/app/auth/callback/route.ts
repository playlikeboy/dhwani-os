import { getActor, homeFor } from "@/server/session";

export const dynamic = "force-dynamic";

/**
 * Post-sign-in landing: route the person to wherever their membership state belongs.
 * Uses a relative Location so the browser stays on the public origin — behind the
 * tunnel `request.url` is the internal host (localhost:3100).
 */
export async function GET() {
  const actor = await getActor();
  const target = actor ? homeFor(actor) : "/login?error=signin";
  return new Response(null, { status: 307, headers: { Location: target, "Cache-Control": "no-store" } });
}
