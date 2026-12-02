"use client";
import * as React from "react";
import { Camera, KeyRound, ScanLine, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { play } from "@/lib/sound";

type Detector = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/** Pull the code out of a scanned value (full check-in URL or bare code). */
export function extractCode(raw: string): string {
  const v = raw.trim();
  try {
    const u = new URL(v);
    return u.searchParams.get("code") ?? v;
  } catch {
    return v;
  }
}

/** Code entry + live QR scanning (BarcodeDetector where supported). */
export function CheckInPanel({
  onSubmit,
  busy,
  initialCode = "",
}: {
  onSubmit: (code: string) => void | Promise<void>;
  busy?: boolean;
  initialCode?: string;
}) {
  const [code, setCode] = React.useState(initialCode);
  const [scanning, setScanning] = React.useState(false);
  const [supported, setSupported] = React.useState(false);
  const video = React.useRef<HTMLVideoElement>(null);
  const stream = React.useRef<MediaStream | null>(null);

  React.useEffect(() => {
    setSupported("BarcodeDetector" in window && Boolean(navigator.mediaDevices?.getUserMedia));
  }, []);

  const stop = React.useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setScanning(false);
  }, []);
  React.useEffect(() => stop, [stop]);

  const scan = async () => {
    try {
      const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
      const detector = new Ctor({ formats: ["qr_code"] });
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setScanning(true);
      await new Promise((r) => setTimeout(r, 50));
      if (!video.current) return;
      video.current.srcObject = stream.current;
      await video.current.play();
      const tick = async () => {
        if (!stream.current || !video.current) return;
        try {
          const found = await detector.detect(video.current);
          const hit = found[0]?.rawValue;
          if (hit) {
            play("success");
            stop();
            const c = extractCode(hit);
            setCode(c);
            await onSubmit(c);
            return;
          }
        } catch {
          /* frame not ready */
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch {
      stop();
      toast.error("Couldn’t open the camera. Type the code shown in the room instead.");
    }
  };

  return (
    <div className="space-y-3">
      {scanning ? (
        <div className="relative overflow-hidden rounded-2xl bg-black">
          <video ref={video} className="aspect-square w-full object-cover" playsInline muted />
          <div className="pointer-events-none absolute inset-8 rounded-3xl border-2 border-lime shadow-[0_0_0_999px_rgb(0_0_0/0.45)]">
            <span className="absolute inset-x-4 top-1/2 h-0.5 animate-[bob_1.4s_ease-in-out_infinite] bg-lime shadow-[0_0_12px_var(--lime)]" />
          </div>
          <Button size="icon-sm" variant="secondary" className="absolute right-3 top-3" onClick={stop} aria-label="Stop scanning">
            <X />
          </Button>
        </div>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) void onSubmit(extractCode(code));
        }}
      >
        <div className="relative flex-1">
          <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Room code"
            className="pl-10 font-mono tracking-wider"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Room check-in code"
          />
        </div>
        <Button type="submit" loading={busy} disabled={!code.trim()} data-sound="success">
          Check in
        </Button>
      </form>
      {supported && !scanning ? (
        <Button variant="outline" className="w-full" onClick={scan}>
          <Camera /> Scan the room QR
        </Button>
      ) : null}
      {!supported ? (
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <ScanLine className="size-3.5" /> Tip: scanning the QR in the room with your phone camera opens this page with the code filled in.
        </p>
      ) : null}
    </div>
  );
}
