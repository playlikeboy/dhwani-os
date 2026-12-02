import { Cassette } from "@/components/music/art";

export const metadata = { title: "Offline" };
export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 text-center">
      <Cassette className="w-52" />
      <div>
        <p className="mb-2 text-xs font-medium text-ink-3">Offline</p>
        <h1 className="text-3xl font-semibold">No internet connection</h1>
        <p className="mt-2 max-w-sm text-sm text-ink-2">
          Dhwani needs a connection to show live room availability or confirm a booking. Nothing was booked while you
          were offline.
        </p>
      </div>
      <a href="/dashboard" className="rounded-full bg-lime px-5 py-2.5 text-sm font-semibold text-lime-ink">
        Try again
      </a>
    </main>
  );
}
