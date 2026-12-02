import { NextResponse } from "next/server";
import { getActor, homeFor } from "@/server/session";

/** Post-OAuth landing: route the person to wherever their membership state belongs. */
export async function GET(request: Request) {
  const actor = await getActor();
  const target = actor ? homeFor(actor) : "/login?error=signin";
  return NextResponse.redirect(new URL(target, request.url));
}
