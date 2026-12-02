import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { BandCard } from "@/components/bands/band-card";
import { BandFilters } from "@/components/bands/filters";
import { BandInbox } from "@/components/bands/inbox";
import { MyBandsStrip } from "@/components/bands/my-bands-strip";
import { DrumIcon, Equalizer, FloatingNotes, GuitarIcon, KeysIcon, MicIcon } from "@/components/music/art";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { MUSICAL_ROLES, type MusicalRole } from "@/lib/constants";
import { BAND_SORTS, type BandSort } from "@/lib/validation/band";
import { discoverBands, listBandGenres, listMyBandInbox, listMyBands } from "@/server/services/bands";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Bands" };

type SP = Promise<{ q?: string; genre?: string; role?: string; open?: string; sort?: string }>;

export default async function BandsPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireMember();
  const sp = await searchParams;
  const role = MUSICAL_ROLES.includes(sp.role as MusicalRole) ? (sp.role as MusicalRole) : undefined;
  const sort = BAND_SORTS.includes(sp.sort as BandSort) ? (sp.sort as BandSort) : "active";
  const filters = { q: sp.q?.slice(0, 80) || undefined, genre: sp.genre?.slice(0, 40) || undefined, role, openOnly: sp.open === "1", sort };
  const [bands, genres, mine, inbox] = await Promise.all([
    discoverBands(db, actor, filters),
    listBandGenres(db, actor),
    listMyBands(db, actor.userId),
    listMyBandInbox(db, actor.userId),
  ]);
  const filtered = Boolean(filters.q || filters.genre || filters.role || filters.openOnly);
  const recruiting = bands.filter((b) => b.openPositions.length > 0).length;

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="grain relative overflow-hidden rounded-[1.75rem] bg-[#0f0f0d] px-5 py-7 text-[#f3efe2] sm:px-8 sm:py-10">
        <div className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[#c6f432]/20 blur-3xl" />
        <FloatingNotes className="pointer-events-none absolute right-4 top-4 hidden w-48 text-[#c6f432]/50 sm:block" />
        <div className="relative max-w-xl">
          <p className="mb-3 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c6f432]">
            <Equalizer bars={4} className="h-3" /> // the lineup
          </p>
          <h1 className="font-display text-4xl font-semibold leading-[1] tracking-tight sm:text-5xl">
            Find your band.
            <br />
            <span className="text-[#c6f432]">Or start one.</span>
          </h1>
          <p className="mt-3 text-[15px] text-[#b9b5a6]">
            {bands.length} official {bands.length === 1 ? "band" : "bands"} in the club
            {recruiting ? ` · ${recruiting} recruiting right now` : ""}.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button asChild size="lg" data-sound="strum">
              <Link href="/bands/create">
                <Plus /> Start a band
              </Link>
            </Button>
            <Button asChild size="lg" variant="ghost" className="text-[#f3efe2] hover:bg-white/10 hover:text-white">
              <Link href="/bands?open=1">Who’s recruiting?</Link>
            </Button>
          </div>
        </div>
        <div className="pointer-events-none absolute bottom-5 right-6 hidden gap-4 text-[#c6f432]/80 md:flex">
          <GuitarIcon className="size-10" />
          <DrumIcon className="size-10" />
          <KeysIcon className="size-10" />
          <MicIcon className="size-10" />
        </div>
      </section>

      <BandInbox inbox={inbox} />

      {mine.length > 0 ? <MyBandsStrip bands={mine} /> : null}

      <section aria-labelledby="discover" className="space-y-4">
        <div>
          <p className="label-mono">// discover</p>
          <h2 id="discover" className="text-xl font-semibold">
            All bands
          </h2>
        </div>
        <BandFilters genres={genres} />
        {bands.length === 0 ? (
          <div className="card">
            <EmptyState
              art={<FloatingNotes className="w-40" />}
              title={filtered ? "No bands match that mix" : "The stage is empty… for now"}
              description={
                filtered
                  ? "Try another genre or clear the filters."
                  : "No official bands yet. Gather your people and be the first one on the lineup."
              }
              action={
                filtered ? (
                  <Button asChild variant="outline">
                    <Link href="/bands">Clear filters</Link>
                  </Button>
                ) : (
                  <Button asChild data-sound="strum">
                    <Link href="/bands/create">
                      <Plus /> Start the first band
                    </Link>
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {bands.map((b, i) => (
              <BandCard key={b.id} band={b} index={i} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
