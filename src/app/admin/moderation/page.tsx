import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { db } from "@/db";
import { Avatar, Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui/primitives";
import { ReverseButton } from "@/components/admin/reverse-button";
import { TabLinks } from "@/components/admin/tab-links";
import { formatDay, formatDayLong, relativeTime } from "@/lib/time";
import { requireAdmin } from "@/server/session";
import { listModerationActions } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Moderation" };

const LABEL = { suspension: "Suspension", room_ban: "Room access revoked", removal: "Removal", warning: "Warning" } as const;
const TONE = { suspension: "danger", room_ban: "coral", removal: "outline", warning: "amber" } as const;
type ModType = keyof typeof LABEL;

export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const actor = await requireAdmin("members.moderate");
  const sp = await searchParams;
  const type = (Object.keys(LABEL) as ModType[]).includes(sp.type as ModType) ? (sp.type as ModType) : undefined;
  const [active, history] = await Promise.all([
    listModerationActions(db, actor, { activeOnly: true }),
    listModerationActions(db, actor, { type, limit: 150 }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="// community health" title="Moderation" description="Active restrictions and the full moderation history." />

      <Card>
        <CardHeader eyebrow={`// ${active.length} active`} title="In effect right now" />
        <div className="p-4">
          {active.length === 0 ? (
            <EmptyState art={<ShieldCheck className="size-10" />} title="All clear" description="No active suspensions or room bans." />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {active.map((a) => (
                <li key={a.id} className="flex flex-col gap-3 rounded-2xl border border-line p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={a.userName} src={a.userImage} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/admin/members/${a.userId}`} className="block truncate font-medium hover:underline">
                        {a.userName}
                      </Link>
                      <Badge tone={TONE[a.type]}>{LABEL[a.type]}</Badge>
                    </div>
                  </div>
                  <p className="text-sm text-ink-2">{a.reason}</p>
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
                    <span>
                      by {a.createdByName} · {a.endsAt ? `ends ${formatDayLong(a.endsAt)}` : "indefinite"}
                    </span>
                    <ReverseButton actionId={a.id} label={`${LABEL[a.type]} for ${a.userName}`} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <section className="space-y-3">
        <TabLinks
          active={type ?? "all"}
          tabs={[
            { key: "all", label: "All", href: "/admin/moderation" },
            ...(Object.keys(LABEL) as ModType[]).map((k) => ({ key: k, label: LABEL[k], href: `/admin/moderation?type=${k}` })),
          ]}
        />
        <Card>
          <ul className="divide-y divide-line">
            {history.length === 0 ? (
              <li className="p-5 text-sm text-ink-3">No moderation actions recorded.</li>
            ) : (
              history.map((a) => (
                <li key={a.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
                  <Avatar name={a.userName} src={a.userImage} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <Link href={`/admin/members/${a.userId}`} className="font-medium hover:underline">
                        {a.userName}
                      </Link>
                      <Badge tone={TONE[a.type]}>{LABEL[a.type]}</Badge>
                      {a.active ? <Badge tone="lime" dot>Active</Badge> : null}
                      {a.reversedAt ? <Badge tone="outline">Reversed</Badge> : null}
                    </p>
                    <p className="truncate text-xs text-ink-2">{a.reason}</p>
                    <p className="text-xs text-ink-3">
                      by {a.createdByName} · {relativeTime(a.createdAt)}
                      {a.endsAt ? ` · until ${formatDay(a.endsAt)}` : ""}
                      {a.reversedAt ? ` · reversed by ${a.reversedByName}` : ""}
                    </p>
                  </div>
                  {a.active ? <ReverseButton actionId={a.id} label={`${LABEL[a.type]} for ${a.userName}`} /> : null}
                </li>
              ))
            )}
          </ul>
        </Card>
      </section>
    </div>
  );
}
