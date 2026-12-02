"use client";
import * as React from "react";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

type Item = { key: string; preview: string; id?: string; error?: string; busy: boolean };
const MAX_EDGE = 1600;

/** Downscale in the browser before upload (fast on mobile data). The server re-validates. */
async function downscale(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.type === "image/gif" || /heic|heif/i.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

async function upload(blob: Blob, name: string, purpose: string): Promise<string> {
  const form = new FormData();
  form.append("file", blob, name);
  form.append("purpose", purpose);
  const res = await fetch("/api/uploads", { method: "POST", body: form });
  const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !json.id) throw new Error(json.error ?? "Upload failed");
  return json.id;
}

/**
 * Multi-photo picker with previews. Uploads each photo as soon as it's picked and
 * reports the ids of finished uploads through `onChange`.
 */
export function PhotoPicker({
  purpose,
  max = 6,
  onChange,
  onBusyChange,
  label = "Add photos",
  compact,
}: {
  purpose: "equipment_report" | "repair" | "equipment";
  max?: number;
  onChange: (ids: string[]) => void;
  onBusyChange?: (busy: boolean) => void;
  label?: string;
  compact?: boolean;
}) {
  const [items, setItems] = React.useState<Item[]>([]);
  const input = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    onChange(items.filter((i) => i.id).map((i) => i.id!));
    onBusyChange?.(items.some((i) => i.busy));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  React.useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (files: FileList | null) => {
    if (!files) return;
    const room = max - items.length;
    const chosen = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > room) toast.error(`You can attach up to ${max} photos.`);
    const added: Item[] = chosen.map((f) => ({ key: `${f.name}-${f.size}-${Math.random()}`, preview: URL.createObjectURL(f), busy: true }));
    setItems((cur) => [...cur, ...added]);
    play("tap");
    await Promise.all(
      chosen.map(async (file, i) => {
        const key = added[i]!.key;
        try {
          if (file.size > 25 * 1024 * 1024) throw new Error("That photo is too large.");
          const blob = await downscale(file);
          const id = await upload(blob, file.name, purpose);
          setItems((cur) => cur.map((it) => (it.key === key ? { ...it, id, busy: false } : it)));
        } catch (e) {
          play("error");
          const msg = e instanceof Error ? e.message : "Upload failed";
          toast.error(msg);
          setItems((cur) => cur.map((it) => (it.key === key ? { ...it, busy: false, error: msg } : it)));
        }
      }),
    );
    if (input.current) input.current.value = "";
  };

  const remove = (key: string) => {
    play("close");
    setItems((cur) => {
      const it = cur.find((x) => x.key === key);
      if (it) URL.revokeObjectURL(it.preview);
      return cur.filter((x) => x.key !== key);
    });
  };

  return (
    <div className={cn("grid gap-2", compact ? "grid-cols-4" : "grid-cols-3 sm:grid-cols-4")}>
      {items.map((it) => (
        <div key={it.key} className="relative aspect-square overflow-hidden rounded-2xl bg-surface-2 animate-[pop_.25s_ease-out]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={it.preview} alt="" className={cn("size-full object-cover transition-opacity", (it.busy || it.error) && "opacity-50")} />
          {it.busy ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="size-5 animate-spin text-white drop-shadow" />
            </span>
          ) : null}
          {it.error ? <span className="absolute inset-x-1 bottom-1 rounded-lg bg-danger/90 px-1.5 py-0.5 text-[10px] font-medium text-white">Failed</span> : null}
          <button
            type="button"
            onClick={() => remove(it.key)}
            aria-label="Remove photo"
            data-sound="off"
            className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur active:scale-90"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {items.length < max ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-line-strong text-ink-3 transition-colors hover:border-lime hover:text-lime-text active:scale-95"
        >
          <Camera className="size-5" />
          <span className="px-1 text-center text-[11px] font-medium leading-tight">{items.length ? "More" : label}</span>
        </button>
      ) : null}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif"
        multiple
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => void pick(e.target.files)}
      />
    </div>
  );
}
