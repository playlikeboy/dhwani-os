import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Vinyl } from "@/components/music/art";

export default function NotFound() {
  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-6 px-6 text-center">
      <Vinyl className="w-36 opacity-90" label="#ff6b4a" />
      <div>
        <p className="text-xs font-medium text-ink-3">404 · Not found</p>
        <h1 className="mt-2 text-3xl font-semibold">Page not found</h1>
        <p className="mt-2 text-ink-2">The page you’re looking for doesn’t exist or you don’t have access to it.</p>
      </div>
      <Button asChild>
        <Link href="/dashboard">Back to Dhwani</Link>
      </Button>
    </main>
  );
}
