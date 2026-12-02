import Link from "next/link";
import { Cassette } from "@/components/music/art";
import { Button } from "@/components/ui/button";

export default function BandNotFound() {
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <Cassette className="w-52" title="TRACK NOT FOUND" />
      <h1 className="mt-8 text-3xl font-semibold">This band isn’t on the lineup</h1>
      <p className="mt-2 max-w-sm text-ink-2">It may be awaiting approval, archived, or the link is wrong.</p>
      <Button asChild className="mt-6">
        <Link href="/bands">Browse bands</Link>
      </Button>
    </div>
  );
}
