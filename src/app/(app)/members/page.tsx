import type { Metadata } from "next";
import Link from "next/link";
import { Users } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { FloatingNotes } from "@/components/music/art";
import { BandmateFinder } from "@/components/members/bandmate-finder";
import { DirectoryFilters } from "@/components/members/directory-filters";
import { MemberCard } from "@/components/members/member-card";
import { AppError } from "@/server/errors";
import { requireMember } from "@/server/session";
import { getDirectoryFacets, searchMembers } from "@/server/services/directory";
import { discoverBands, listMyBands } from "@/server/services/bands";

export const metadata: Metadata = { title: "Musicians" };

const PAGE = 24;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

export default async function MembersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const actor = await requireMember();
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page) ?? 1) || 1);

  let data;
  try {
    data = await Promise.all([
      searchMembers(db, actor, {
        q: one(sp.q),
        role: one(sp.role),
        instrument: one(sp.instrument),
        genre: one(sp.genre),
        year: one(sp.year),
        entryYear: one(sp.batch),
        bandId: one(sp.band),
        lookingForBand: one(sp.open) === "1" ? true : undefined,
        limit: PAGE,
        offset: (page - 1) * PAGE,
      }),
      getDirectoryFacets(db, actor),
      discoverBands(db, actor, { sort: "name" }),
      listMyBands(db, actor.userId),
    ]);
  } catch (err) {
    if (err instanceof AppError) {
      return (
        <EmptyState
          art={<Users className="size-10" />}
          title="The directory is closed"
          description={err.message}
          className="card mt-6"
        />
      );
    }
    throw err;
  }
  const [result, facets, bands, mine] = data;
  const ledBands = mine.filter((b) => (b.role === "leader" || b.role === "co_leader") && b.status === "approved");
  const pages = Math.max(1, Math.ceil(result.total / PAGE));
  const qs = (p: number) => {
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const s = one(v);
      if (s && k !== "page") n.set(k, s);
    }
    n.set("page", String(p));
    return `?${n.toString()}`;
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// the roster"
        title="Musicians"
        description="Every active Dhwani member — find a voice, a groove, or your next bandmate."
      />

      <BandmateFinder ledBands={ledBands.map((b) => ({ slug: b.slug, name: b.name }))} />

      <section aria-labelledby="dir-title" className="space-y-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="label-mono">// directory</p>
            <h2 id="dir-title" className="text-2xl font-semibold">
              {result.total} {result.total === 1 ? "musician" : "musicians"}
            </h2>
          </div>
        </div>
        <DirectoryFilters facets={{ ...facets, bands: bands.map((b) => ({ id: b.id, name: b.name })) }} />

        {result.items.length === 0 ? (
          <EmptyState
            className="card"
            art={<FloatingNotes className="w-40" />}
            title="No one matches that mix"
            description="Loosen a filter or two — the club is bigger than it looks."
            action={
              <Button asChild variant="outline">
                <Link href="/members">Clear filters</Link>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {result.items.map((m, i) => (
              <div key={m.userId} className="animate-rise" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
                <MemberCard m={m} from={result.activityFrom} to={result.activityTo} />
              </div>
            ))}
          </div>
        )}

        {pages > 1 ? (
          <nav className="flex items-center justify-center gap-2" aria-label="Pagination">
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={qs(page - 1)}>Previous</Link>
              </Button>
            ) : null}
            <span className="label-mono px-2">
              {page} / {pages}
            </span>
            {page < pages ? (
              <Button asChild variant="outline" size="sm">
                <Link href={qs(page + 1)}>Next</Link>
              </Button>
            ) : null}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
