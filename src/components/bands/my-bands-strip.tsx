import Link from "next/link";
import { Plus } from "lucide-react";
import { AvatarStack, Badge } from "@/components/ui/primitives";
import type { MyBand } from "@/server/services/bands";
import { BandCover } from "./band-cover";
import { BAND_ROLE_LABEL, BAND_STATUS_META } from "./labels";

export function MyBandsStrip({ bands }: { bands: MyBand[] }) {
  return (
    <section aria-labelledby="my-bands">
      <div className="mb-3 flex items-end justify-between">
        <div>
          <p className="label-mono">// your lineup</p>
          <h2 id="my-bands" className="text-xl font-semibold">
            Your bands
          </h2>
        </div>
      </div>
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:px-0">
        {bands.map((b) => {
          const status = BAND_STATUS_META[b.status];
          return (
            <Link
              key={b.id}
              href={`/bands/${b.slug}`}
              className="card group relative w-64 shrink-0 snap-start overflow-hidden transition-transform active:scale-[0.98]"
            >
              <BandCover name={b.name} accentColor={b.accentColor} logoUrl={b.logoUrl} className="h-24" animated={false} />
              <div className="p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate font-display text-lg font-semibold">{b.name}</p>
                  {b.status !== "approved" && status ? <Badge tone={status.tone}>{status.label}</Badge> : null}
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-ink-3">
                  <span>
                    {BAND_ROLE_LABEL[b.role]} · {b.primaryGenre}
                  </span>
                  <AvatarStack people={b.members.map((m) => ({ name: m.displayName, image: m.avatarUrl }))} max={3} size="xs" />
                </div>
              </div>
            </Link>
          );
        })}
        <Link
          href="/bands/create"
          className="flex w-44 shrink-0 snap-start flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong text-sm font-medium text-ink-2 transition-colors hover:border-lime-text hover:text-ink"
          data-sound="strum"
        >
          <span className="flex size-11 items-center justify-center rounded-full bg-lime text-lime-ink">
            <Plus className="size-5" />
          </span>
          Start a band
        </Link>
      </div>
    </section>
  );
}
