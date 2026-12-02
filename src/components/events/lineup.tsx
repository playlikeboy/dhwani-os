import Link from "next/link";
import { Check } from "lucide-react";
import type { EventDetail } from "@/server/services/events";
import { Avatar } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { PARTICIPANT_ROLE_LABELS } from "./labels";

export function Lineup({ participants }: { participants: EventDetail["participants"] }) {
  const roles = (Object.keys(PARTICIPANT_ROLE_LABELS) as Array<keyof typeof PARTICIPANT_ROLE_LABELS>).filter(
    (r) => participants[r].length > 0,
  );
  if (roles.length === 0) {
    return <p className="text-sm text-ink-3">The lineup will be announced soon.</p>;
  }
  return (
    <div className="space-y-6">
      {roles.map((role) => (
        <div key={role}>
          <p className="label-mono mb-3">// {PARTICIPANT_ROLE_LABELS[role]}</p>
          <ul className={cn("grid gap-2", role === "performer" ? "sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
            {participants[role].map((p) => {
              const inner = (
                <>
                  <Avatar name={p.name} src={p.image} size={role === "performer" ? "md" : "sm"} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-semibold", role === "performer" ? "text-[15px]" : "text-sm")}>{p.name}</span>
                    <span className="text-xs text-ink-3">{p.kind === "band" ? "Band" : "Member"}</span>
                  </span>
                  {p.attended ? (
                    <span className="flex size-6 items-center justify-center rounded-full bg-lime text-lime-ink" title="Attended">
                      <Check className="size-3.5" />
                    </span>
                  ) : null}
                </>
              );
              const cls = "flex items-center gap-3 rounded-2xl border border-line bg-surface p-2.5 transition-colors";
              return (
                <li key={p.participantId}>
                  {p.kind === "band" && p.bandSlug ? (
                    <Link href={`/bands/${p.bandSlug}`} className={cn(cls, "hover:border-line-strong")}>
                      {inner}
                    </Link>
                  ) : p.userId ? (
                    <Link href={`/members/${p.userId}`} className={cn(cls, "hover:border-line-strong")}>
                      {inner}
                    </Link>
                  ) : (
                    <div className={cls}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
