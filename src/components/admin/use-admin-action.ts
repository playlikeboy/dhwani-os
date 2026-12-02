"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/server/errors";
import { play, type SoundName } from "@/lib/sound";

/** Run a server action with toast + sound + refresh. Returns data or undefined. */
export function useAdminAction() {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const exec = React.useCallback(
    async <T,>(
      key: string,
      fn: () => Promise<ActionResult<T>>,
      opts: { success?: string; sound?: SoundName; refresh?: boolean; quiet?: boolean } = {},
    ): Promise<{ ok: true; data: T } | { ok: false }> => {
      setPending(key);
      try {
        const res = await fn();
        if (!res.ok) {
          play("error");
          toast.error(res.error);
          return { ok: false };
        }
        if (!opts.quiet) {
          play(opts.sound ?? "success");
          const msg = opts.success ?? res.message;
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
