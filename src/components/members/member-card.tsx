import Link from "next/link";
import { ClubBadgePill } from "@/components/badges/club-badge";
import { Avatar, BatchBadge, Badge } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import { MiniGraph } from "@/components/activity/contribution-graph";
import { buildGraph } from "@/lib/contribution";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { batchBadge, cn } from "@/lib/utils";
import type { MemberBadge } from "@/server/services/badges";
import { StreakFlame } from "./streak";

export type MemberCardData = {
  userId: string;
  displayName: string;
  image: string | null;
  entryYear: number | null;
  academicYear: number | null;
  department: string | null;
  primaryRole: MusicalRole;
  genres: string[];
  lookingForBand: boolean;
  badges?: MemberBadge[];
  bands: Array<{ id: string; name: string; slug: string; accentColor: string }>;
  activity: Record<string, number>;
  activityCount: number;
  currentStreak: number;
};

export function miniCounts(activity: Record<string, number>, from: string, to: string): number[] {
  return buildGraph({ days: activity, from, to })
    .flat()
    .map((c) => (c.inRange ? c.count : 0));
}

export function MemberCard({
  m,
  from,
  to,
  footer,
  reasons,
  className,
}: {
  m: MemberCardData;
  from: string;
  to: string;
  footer?: React.ReactNode;
  reasons?: string[];
  className?: string;
}) {
  return (
    <article
      className={cn(
        "card group relative flex flex-col overflow-hidden p-4 transition-all duration-300 hover:-translate-y-1 hover:border-line-strong",
        className,
      )}
    >
      <Link href={`/members/${m.userId}`} className="absolute inset-0 z-0" aria-label={`Open ${m.displayName}'s profile`} />
      <div className="pointer-events-none relative flex items-start gap-3">
        <div className="relative">
          <Avatar name={m.displayName} src={m.image} size="lg" />
          <span className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border-2 border-surface bg-lime text-lime-ink">
            <RoleIcon role={m.primaryRole} className="size-3.5" animate={false} />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[15px] font-semibold">{m.displayName}</h3>
            <BatchBadge value={batchBadge(m.entryYear)} />
          </div>
          <p className="truncate text-xs text-ink-3">
            {ROLE_LABELS[m.primaryRole]}
            {m.department ? ` · ${m.department}` : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StreakFlame days={m.currentStreak} />
            {m.badges?.slice(0, 2).map((b) => (
              <ClubBadgePill key={b.id} name={b.name} icon={b.icon} tone={b.tone} size="xs" />
            ))}
            {m.lookingForBand ? (
              <Badge tone="lime" className="!px-2 !py-0 text-[10px]">
                Open to bands
              </Badge>
            ) : null}
          </div>
        </div>
      </div>
      {reasons && reasons.length > 0 ? (
        <div className="pointer-events-none relative mt-3 flex flex-wrap gap-1.5">
          {reasons.map((r) => (
            <Badge key={r} tone="solid" className="text-[11px]">
              {r}
            </Badge>
          ))}
        </div>
      ) : null}
      <div className="pointer-events-none relative mt-3 flex flex-wrap gap-1">
        {m.genres.slice(0, 3).map((g) => (
          <Badge key={g} tone="outline" className="text-[11px]">
            {g}
          </Badge>
        ))}
        {m.genres.length > 3 ? <span className="text-[11px] text-ink-3">+{m.genres.length - 3}</span> : null}
      </div>
      <div className="pointer-events-none relative mt-4">
        <MiniGraph counts={miniCounts(m.activity, from, to)} className="w-full" />
        <p className="mt-1.5 flex justify-between text-[10px] text-ink-3">
          <span>12 weeks</span>
          <span>{m.activityCount} verified sessions</span>
        </p>
      </div>
      {m.bands.length > 0 ? (
        <div className="relative z-10 mt-3 flex flex-wrap gap-1.5">
          {m.bands.slice(0, 3).map((b) => (
            <Link
              key={b.id}
              href={`/bands/${b.slug}`}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-medium hover:bg-surface-3"
            >
              <span className="size-2 rounded-full" style={{ background: b.accentColor }} />
              {b.name}
            </Link>
          ))}
        </div>
      ) : null}
      {footer ? <div className="relative z-10 mt-4">{footer}</div> : null}
    </article>
  );
}
