import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { db } from "@/db";
import { BandCard } from "@/components/bands/band-card";
import { BandFilters } from "@/components/bands/filters";
import { BandInbox } from "@/components/bands/inbox";
import { MyBandsStrip } from "@/components/bands/my-bands-strip";
import { FloatingNotes } from "@/components/music/art";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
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
      <PageHeader
        title="Bands"
        description={`${bands.length} official ${bands.length === 1 ? "band" : "bands"} in the club${recruiting ? ` · ${recruiting} recruiting right now` : ""}.`}
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/bands?open=1">Who’s recruiting?</Link>
            </Button>
            <Button asChild data-sound="strum">
              <Link href="/bands/create">
                <Plus /> Start a band
              </Link>
            </Button>
          </>
        }
        className="mb-0 md:mb-0"
      />

      <BandInbox inbox={inbox} />

      {mine.length > 0 ? <MyBandsStrip bands={mine} /> : null}

      <section aria-labelledby="discover" className="space-y-4">
        <div>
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
