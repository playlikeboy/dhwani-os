import Link from "next/link";
import { ChevronRight, DoorClosed } from "lucide-react";
import { ClubBadgePill } from "@/components/badges/club-badge";
import { Avatar, BatchBadge, Badge } from "@/components/ui/primitives";
import { ROLE_LABEL } from "@/lib/permissions";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { formatDay } from "@/lib/time";
import { batchBadge } from "@/lib/utils";
import type { AdminMemberRow } from "@/server/services/members-admin";
import { StateBadge } from "./state-badge";

export function MemberTable({ rows }: { rows: AdminMemberRow[] }) {
  return (
    <>
      {/* phone: cards */}
      <ul className="space-y-2 md:hidden">
        {rows.map((m) => (
          <li key={m.userId}>
            <Link href={`/admin/members/${m.userId}`} className="card flex items-center gap-3 p-3 active:scale-[0.99]">
              <Avatar name={m.displayName ?? m.name} src={m.image} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate font-medium">
                  <span className="truncate">{m.displayName ?? m.name}</span>
                  <BatchBadge value={batchBadge(m.entryYear)} />
                </p>
                <p className="truncate text-xs text-ink-3">
                  {m.rollNo ?? m.email} · {m.bookingsAttended}/{m.bookingsTotal} attended
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <StateBadge state={m.state} />
                  {m.roomBan ? (
                    <Badge tone="coral">
                      <DoorClosed className="size-3" /> Room ban
                    </Badge>
                  ) : null}
                  {m.role !== "member" ? <Badge tone="sage">{ROLE_LABEL[m.role]}</Badge> : null}
                  {m.badges.map((b) => (
                    <ClubBadgePill key={b.id} name={b.name} icon={b.icon} tone={b.tone} size="xs" />
                  ))}
                </div>
              </div>
              <ChevronRight className="size-4 text-ink-3" />
            </Link>
          </li>
        ))}
      </ul>
      {/* desktop: table */}
      <div className="card hidden overflow-hidden md:block">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-surface-2/50 text-left">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-mono [&>th]:text-[10.5px] [&>th]:font-medium [&>th]:uppercase [&>th]:tracking-[0.14em] [&>th]:text-ink-3">
              <th>Member</th>
              <th>Roll no · branch</th>
              <th>Status</th>
              <th className="text-right">Bookings</th>
              <th className="text-right">Bands</th>
              <th className="text-right">30d</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((m) => (
              <tr key={m.userId} className="group transition-colors hover:bg-surface-2/60">
                <td className="px-4 py-3">
                  <Link href={`/admin/members/${m.userId}`} className="flex items-center gap-3">
                    <Avatar name={m.displayName ?? m.name} src={m.image} size="sm" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 font-medium group-hover:underline">
                        {m.displayName ?? m.name}
                        <BatchBadge value={batchBadge(m.entryYear)} />
                      </span>
                      <span className="block truncate text-xs text-ink-3">{m.email}</span>
                    </span>
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <span className="block font-mono text-xs">{m.rollNo ?? "—"}</span>
                  <span className="block max-w-48 truncate text-xs text-ink-3">
                    {m.department ?? ""}
                    {m.primaryRole ? ` · ${ROLE_LABELS[m.primaryRole as MusicalRole] ?? m.primaryRole}` : ""}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <StateBadge state={m.state} />
                    {m.roomBan ? <Badge tone="coral">Room ban</Badge> : null}
                    {m.role !== "member" ? <Badge tone="sage">{ROLE_LABEL[m.role]}</Badge> : null}
                    {m.badges.slice(0, 2).map((b) => (
                      <ClubBadgePill key={b.id} name={b.name} icon={b.icon} tone={b.tone} size="xs" />
                    ))}
                    {m.badges.length > 2 ? <span className="text-xs text-ink-3">+{m.badges.length - 2}</span> : null}
                  </div>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {m.bookingsAttended}
                  <span className="text-ink-3">/{m.bookingsTotal}</span>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{m.activeBands}</td>
                <td className="px-4 py-3 text-right tabular-nums">{m.activity30d}</td>
                <td className="px-4 py-3 text-xs text-ink-3">{m.joinedAt ? formatDay(m.joinedAt) : m.appliedAt ? `applied ${formatDay(m.appliedAt)}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
