"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="max-w-md rounded-2xl border border-line bg-surface p-6 sm:p-8">
        <p className="text-xs font-medium text-coral">Unexpected error</p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Something went wrong</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">
          This page hit an unexpected error. Nothing you submitted was partially saved — try reloading or head back to the dashboard.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-ink-3">Reference: {error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button onClick={reset}>Try again</Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Back to home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
