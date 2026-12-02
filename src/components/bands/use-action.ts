"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/server/errors";
import { play, type SoundName } from "@/lib/sound";

/**
 * Run a server action with consistent feedback: toast, sound, router refresh.
 * Returns the data on success, or undefined on failure.
 */
export function useBandAction() {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const exec = React.useCallback(
    async <T,>(
      key: string,
      fn: () => Promise<ActionResult<T>>,
      opts: { success?: string | ((data: T) => string); sound?: SoundName; refresh?: boolean } = {},
    ): Promise<T | undefined> => {
      setPending(key);
      try {
        const res = await fn();
        if (!res.ok) {
          play("error");
          toast.error(res.error);
          return undefined;
        }
        play(opts.sound ?? "success");
        const msg = typeof opts.success === "function" ? opts.success(res.data) : (opts.success ?? res.message);
        if (msg) toast.success(msg);
        if (opts.refresh !== false) router.refresh();
        return res.data;
      } catch {
        play("error");
        toast.error("Network hiccup — please try again.");
        return undefined;
      } finally {
        setPending(null);
      }
    },
    [router],
  );
  return { exec, pending };
}
