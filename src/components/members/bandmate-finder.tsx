"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import { GENRES, MUSICAL_ROLES, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { play } from "@/lib/sound";
import { findBandmatesAction } from "@/server/actions/members";
import { MemberCard, type MemberCardData } from "./member-card";

type Match = MemberCardData & { reasons: string[]; score: number };
type LedBand = { slug: string; name: string };

export function BandmateFinder({ ledBands }: { ledBands: LedBand[] }) {
  const [roles, setRoles] = React.useState<MusicalRole[]>([]);
  const [genres, setGenres] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<{ items: Match[]; from: string; to: string } | null>(null);

  const search = async () => {
    if (roles.length === 0) {
      play("error");
      toast.error("Pick at least one role you need.");
      return;
    }
    setBusy(true);
    const res = await findBandmatesAction({ roles, genres, limit: 12 });
    setBusy(false);
    if (!res.ok) {
      play("error");
      toast.error(res.error);
      return;
    }
    play(res.data.items.length ? "strum" : "close");
    setResult({ items: res.data.items as Match[], from: res.data.activityFrom, to: res.data.activityTo });
  };

  return (
    <section className="card relative overflow-hidden p-5 sm:p-7" aria-labelledby="bandmates-title">
      <h2 id="bandmates-title" className="max-w-md text-2xl font-semibold leading-tight sm:text-3xl">
        Need a drummer who loves blues?
      </h2>
      <p className="mt-2 max-w-lg text-sm text-ink-2">
        Pick the roles your band is missing and the sound you’re going for. We match on instruments, genres and who’s been
        showing up to practice — nothing else.
      </p>
      <div className="relative mt-6 space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium text-ink">Roles you need</p>
          <div className="flex flex-wrap gap-2">
            {MUSICAL_ROLES.filter((r) => r !== "other").map((r) => {
              const on = roles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setRoles(on ? roles.filter((x) => x !== r) : roles.length < 6 ? [...roles, r] : roles)}
                  className={
                    "inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-all active:scale-95 " +
                    (on ? "border-transparent bg-lime text-lime-ink" : "border-line text-ink-2 hover:border-line-strong hover:text-ink")
                  }
                >
                  <RoleIcon role={r} className="size-4" animate={on} />
                  {ROLE_LABELS[r]}
                </button>
              );
            })}
          </div>
        </div>
        <div className="[&_button[aria-pressed=false]]:border-line [&_button[aria-pressed=false]]:bg-transparent [&_button[aria-pressed=false]]:text-ink-2">
          <p className="mb-2 text-sm font-medium text-ink">Sound (optional)</p>
          <ChipGroup aria-label="Genres" options={GENRES.slice(0, 14)} value={genres} onChange={setGenres} max={6} />
        </div>
        <Button size="lg" onClick={search} loading={busy} data-sound="strum">
          <Wand2 /> Find matches
        </Button>
      </div>

      <AnimatePresence>
        {result ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="relative mt-7 rounded-2xl bg-surface-2 p-3 text-ink sm:p-4"
          >
            {result.items.length === 0 ? (
              <EmptyState
                art={<Sparkles className="size-10" />}
                title="No matches yet"
                description="Nobody fits that combo right now. Try fewer genres, or post an open position on your band page."
              />
            ) : (
              <>
                <p className="label-mono mb-3 px-1">{result.items.length} musicians, best match first</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {result.items.map((m, i) => (
                    <motion.div key={m.userId} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                      <MemberCard
                        m={m}
                        from={result.from}
                        to={result.to}
                        reasons={m.reasons}
                        footer={
                          ledBands.length > 0 ? (
                            <Button asChild size="sm" variant="secondary" className="w-full">
                              <Link href={`/bands/${ledBands[0]!.slug}?invite=${m.userId}`}>Invite to {ledBands[0]!.name}</Link>
                            </Button>
                          ) : (
                            <Button asChild size="sm" variant="secondary" className="w-full">
                              <Link href={`/members/${m.userId}`}>View profile</Link>
                            </Button>
                          )
                        }
                      />
                    </motion.div>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}
