import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import type { Executor } from "@/db";
import { uploads } from "@/db/schema";
import { type Actor, assertActiveMember } from "./actor";
import { invalid } from "./errors";

/** Max raw upload accepted from a browser. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Max images attached to one report / update. */
export const MAX_IMAGES_PER_REPORT = 6;
const MAX_EDGE = 1600;
const MAX_PIXELS = 40_000_000; // decompression-bomb guard

export const UPLOAD_PURPOSES = ["equipment_report", "repair", "equipment", "meeting", "campaign"] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

type Sniffed = "jpeg" | "png" | "webp" | "heic" | "gif";

/** Identify the image from its magic bytes. The client's MIME type is never trusted. */
export function sniffImage(buf: Buffer): Sniffed | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf.toString("ascii", 0, 4) === "GIF8") return "gif";
  if (buf.toString("ascii", 4, 8) === "ftyp") {
    const brand = buf.toString("ascii", 8, 12);
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1", "avif"].includes(brand)) return "heic";
  }
  return null;
}

export type SavedUpload = { id: string; width: number | null; height: number | null; bytes: number };

/**
 * Validate an uploaded image, re-encode it to WebP (auto-rotated, EXIF/GPS stripped,
 * max 1600px edge) and store it. Re-encoding means only pixels we produced are ever served.
 */
export async function saveImageUpload(
  db: Executor,
  actor: Actor,
  file: { bytes: Buffer | ArrayBuffer | Uint8Array; name?: string | null },
  purpose: UploadPurpose,
): Promise<SavedUpload> {
  assertActiveMember(actor);
  if (!UPLOAD_PURPOSES.includes(purpose)) throw invalid("Unknown upload purpose.");
  const input = Buffer.isBuffer(file.bytes) ? file.bytes : Buffer.from(file.bytes as ArrayBuffer);
  if (input.length === 0) throw invalid("That file is empty.");
  if (input.length > MAX_UPLOAD_BYTES) throw invalid("Photos must be 8 MB or smaller.");
  const kind = sniffImage(input);
  if (!kind) throw invalid("Only JPEG, PNG, WebP, GIF or HEIC photos are allowed.");

  let out: { data: Buffer; info: { width?: number; height?: number } };
  try {
    out = await sharp(input, { limitInputPixels: MAX_PIXELS, animated: false, failOn: "error" })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw invalid(
      kind === "heic"
        ? "This HEIC photo couldn't be read. Set your camera to “Most compatible” or share it as JPEG."
        : "That image looks damaged and couldn't be read.",
    );
  }
  const name = file.name ? file.name.replace(/[^\w.\- ]+/g, "").slice(0, 120) || null : null;
  const [row] = await db
    .insert(uploads)
    .values({
      ownerId: actor.userId,
      purpose,
      mime: "image/webp",
      bytes: out.data.length,
      width: out.info.width ?? null,
      height: out.info.height ?? null,
      sha256: createHash("sha256").update(out.data).digest("hex"),
      filename: name,
      data: out.data,
    })
    .returning({ id: uploads.id, width: uploads.width, height: uploads.height, bytes: uploads.bytes });
  return row!;
}

/**
 * Check that upload ids belong to the actor, have the expected purpose, and exist.
 * Used before attaching uploads to a record so nobody can attach someone else's file.
 */
export async function assertOwnUploads(db: Executor, actor: Actor, ids: string[], purpose: UploadPurpose): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  if (unique.length > MAX_IMAGES_PER_REPORT) throw invalid(`Attach at most ${MAX_IMAGES_PER_REPORT} photos.`);
  const rows = await db
    .select({ id: uploads.id })
    .from(uploads)
    .where(and(inArray(uploads.id, unique), eq(uploads.ownerId, actor.userId), eq(uploads.purpose, purpose)));
  if (rows.length !== unique.length) throw invalid("One of the photos couldn't be found. Please upload it again.");
  return unique;
}
