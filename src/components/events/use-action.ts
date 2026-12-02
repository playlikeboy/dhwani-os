"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/server/errors";
import { play, type SoundName } from "@/lib/sound";

/** Run a server action with toast + sound + refresh. Returns data, or undefined on failure. */
export function useAction() {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const exec = React.useCallback(
    async <T,>(
      key: string,
      fn: () => Promise<ActionResult<T>>,
      opts: { success?: string | ((data: T) => string) | false; sound?: SoundName | false; refresh?: boolean } = {},
    ): Promise<{ ok: true; data: T } | { ok: false }> => {
      setPending(key);
      try {
        const res = await fn();
        if (!res.ok) {
          play("error");
          toast.error(res.error);
          return { ok: false };
        }
        if (opts.sound !== false) play(opts.sound ?? "success");
        if (opts.success !== false) {
          const msg = typeof opts.success === "function" ? opts.success(res.data) : (opts.success ?? res.message);
          if (msg) toast.success(msg);
        }
        if (opts.refresh !== false) router.refresh();
        return { ok: true, data: res.data };
      } catch {
        play("error");
        toast.error("Network hiccup — please try again.");
        return { ok: false };
      } finally {
        setPending(null);
      }
    },
    [router],
  );
  return { exec, pending };
}
