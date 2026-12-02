"use client";
import * as React from "react";
import { Dialog } from "radix-ui";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

/** Thumbnail strip that opens a swipeable full-screen viewer. */
export function PhotoGallery({ photos, className, size = "md" }: { photos: string[]; className?: string; size?: "sm" | "md" }) {
  const [open, setOpen] = React.useState<number | null>(null);
  const touch = React.useRef<number | null>(null);
  if (photos.length === 0) return null;
  const go = (d: number) => {
    play("tap");
    setOpen((i) => (i === null ? i : (i + d + photos.length) % photos.length));
  };
  return (
    <>
      <div className={cn("flex flex-wrap gap-2", className)}>
        {photos.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => setOpen(i)}
            className={cn(
              "overflow-hidden rounded-xl bg-surface-2 ring-1 ring-line transition-transform hover:scale-[1.03] active:scale-95",
              size === "sm" ? "size-14" : "size-20 sm:size-24",
            )}
            aria-label={`Open photo ${i + 1} of ${photos.length}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="" loading="lazy" className="size-full object-cover" />
          </button>
        ))}
      </div>
      <Dialog.Root open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed inset-0 z-[60] flex items-center justify-center focus:outline-none"
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") go(1);
              if (e.key === "ArrowLeft") go(-1);
            }}
            onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
            onTouchEnd={(e) => {
              const start = touch.current;
              const end = e.changedTouches[0]?.clientX;
              if (start != null && end != null && Math.abs(end - start) > 50) go(end < start ? 1 : -1);
              touch.current = null;
            }}
          >
            <Dialog.Title className="sr-only">Photo viewer</Dialog.Title>
            <Dialog.Description className="sr-only">Swipe or use arrow keys to browse photos</Dialog.Description>
            {open !== null ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={open} src={photos[open]} alt="" className="max-h-[86dvh] max-w-[94vw] rounded-2xl object-contain animate-[modal-in_.2s_ease-out]" />
            ) : null}
            <Dialog.Close className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] flex size-10 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Close">
              <X className="size-5" />
            </Dialog.Close>
            {photos.length > 1 ? (
              <>
                <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-3 flex size-11 items-center justify-center rounded-full bg-white/10 text-white">
                  <ChevronLeft />
                </button>
                <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-3 flex size-11 items-center justify-center rounded-full bg-white/10 text-white">
                  <ChevronRight />
                </button>
                <p className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] font-mono text-xs text-white/70">
                  {(open ?? 0) + 1} / {photos.length}
                </p>
              </>
            ) : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
