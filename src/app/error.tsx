"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Cassette } from "@/components/music/art";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-6 px-6 text-center">
      <Cassette className="w-52" title="TAPE JAMMED" />
      <div>
        <p className="label-mono">// feedback loop</p>
        <h1 className="mt-2 text-3xl font-semibold">Something went off-key</h1>
        <p className="mt-2 max-w-sm text-ink-2">
          We hit an unexpected error. Nothing you submitted was half-saved — try again.
          {error.digest ? <span className="mt-1 block font-mono text-xs text-ink-3">ref {error.digest}</span> : null}
        </p>
      </div>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
