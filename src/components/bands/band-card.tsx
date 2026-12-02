import Link from "next/link";
import { Clock3, Users } from "lucide-react";
import { Equalizer, RoleIcon } from "@/components/music/art";
import { AvatarStack, Badge } from "@/components/ui/primitives";
import { ROLE_LABELS } from "@/lib/constants";
import type { BandCard as BandCardData } from "@/server/services/bands";
import { cn } from "@/lib/utils";
import { BandCover } from "./band-cover";
import { RequestJoinButton } from "./join-controls";

const ACTIVITY = {
  hot: { label: "On fire", className: "text-lime-text" },
  active: { label: "Active", className: "text-lime-text" },
  quiet: { label: "Quiet lately", className: "text-ink-3" },
} as const;

export function BandCard({ band, index = 0 }: { band: BandCardData; index?: number }) {
  const act = ACTIVITY[band.activity];
  return (
    <article
      className="card group relative flex animate-rise flex-col overflow-hidden transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_60px_-28px_var(--band)]"
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms`, ["--band" as string]: band.accentColor }}
    >
      <Link href={`/bands/${band.slug}`} className="absolute inset-0 z-10" aria-label={`Open ${band.name}`} />
      <BandCover
        name={band.name}
        accentColor={band.accentColor}
        logoUrl={band.logoUrl}
        className="h-36 transition-transform duration-500 group-hover:scale-[1.03]"
        animated={band.activity !== "quiet"}
      />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate font-display text-xl font-semibold leading-tight">{band.name}</h3>
            {band.tagline ? <p className="truncate text-sm text-ink-3">{band.tagline}</p> : null}
          </div>
          <span className={cn("flex shrink-0 items-center gap-1.5 text-[11px] font-medium", act.className)} title={`${band.recentSessions} attended sessions in the last 30 days`}>
            {band.activity === "quiet" ? <Clock3 className="size-3.5" /> : <Equalizer bars={4} className="h-3" />}
            {act.label}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="solid">{band.primaryGenre}</Badge>
          {band.secondaryGenres.slice(0, 2).map((g) => (
            <Badge key={g} tone="outline">
              {g}
            </Badge>
          ))}
        </div>
        {band.openPositions.length > 0 ? (
          <div>
            <p className="label-mono mb-1.5">// open positions</p>
            <div className="flex flex-wrap gap-1.5">
              {band.openPositions.slice(0, 4).map((p) => (
                <span
                  key={p.role}
                  className="inline-flex items-center gap-1.5 rounded-full border border-coral/40 bg-coral/10 px-2.5 py-1 text-xs font-medium text-coral"
                >
                  <RoleIcon role={p.role} className="size-3.5" animate={false} />
                  {ROLE_LABELS[p.role]}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="flex items-center gap-2 text-xs text-ink-3">
            <AvatarStack people={band.members.map((m) => ({ name: m.displayName, image: m.avatarUrl }))} max={4} size="xs" />
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> {band.memberCount}
            </span>
          </span>
          <div className="relative z-20">
            {band.relation === "member" ? (
              <Badge tone="lime" dot>
                Your band
              </Badge>
            ) : band.relation === "requested" ? (
              <Badge tone="amber">Requested</Badge>
            ) : band.relation === "invited" ? (
              <Badge tone="coral">Invited you</Badge>
            ) : (
              <RequestJoinButton
                bandId={band.id}
                bandName={band.name}
                openRoles={band.openPositions.map((p) => p.role)}
                size="sm"
                variant="outline"
              />
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
