import { NextResponse } from "next/server";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { getActor } from "@/server/session";
import { MAX_UPLOAD_BYTES, saveImageUpload, UPLOAD_PURPOSES, type UploadPurpose } from "@/server/uploads";

export const dynamic = "force-dynamic";

/** POST multipart/form-data { file, purpose } → { id }. Signed-in active members only. */
export async function POST(request: Request) {
  try {
    const actor = await getActor();
    if (!actor) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    const len = Number(request.headers.get("content-length") ?? 0);
    if (len > MAX_UPLOAD_BYTES + 64 * 1024) return NextResponse.json({ error: "Photos must be 8 MB or smaller." }, { status: 413 });
    await rateLimit(db, `upload:${actor.userId}`, 40, 600);
    const form = await request.formData();
    const file = form.get("file");
    const purpose = String(form.get("purpose") ?? "");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file received." }, { status: 400 });
    if (!(UPLOAD_PURPOSES as readonly string[]).includes(purpose)) return NextResponse.json({ error: "Unknown upload purpose." }, { status: 400 });
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "Photos must be 8 MB or smaller." }, { status: 413 });
    const saved = await saveImageUpload(db, actor, { bytes: Buffer.from(await file.arrayBuffer()), name: file.name }, purpose as UploadPurpose);
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    if (err instanceof AppError) {
      const status = err.code === "UNAUTHENTICATED" ? 401 : err.code === "FORBIDDEN" ? 403 : err.code === "RATE_LIMITED" ? 429 : 400;
      return NextResponse.json({ error: err.message }, { status });
    }
    console.error("[uploads] failed", err);
    return NextResponse.json({ error: "Upload failed. Please try again." }, { status: 500 });
  }
}
