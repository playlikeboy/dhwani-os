"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Archive, Check, Crown, Pause, Play, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { Avatar, Badge } from "@/components/ui/primitives";
import { Select } from "@/components/ui/form";
import { RoleIcon } from "@/components/music/art";
import { BandMark } from "@/components/bands/band-cover";
import { MemberSearch } from "@/components/bands/member-search";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { relativeTime } from "@/lib/time";
import {
  adminAddMemberAction,
  adminRemoveMemberAction,
  archiveBandAction,
  changeLeaderAction,
  decideBandAction,
  reactivateBandAction,
  searchBandCandidatesAction,
  suspendBandAction,
} from "@/server/actions/admin-bands";
import { useAdminAction } from "./use-admin-action";

type Member = { userId: string; displayName: string; avatarUrl: string | null; role: string; primaryRole: string | null; instrument?: string | null };

export type PendingBand = {
  id: string;
  name: string;
  primaryGenre: string;
  description: string;
  accentColor: string;
  logoUrl: string | null;
  createdAt: string;
  createdByName: string | null;
  members: Member[];
};

export function PendingBandCard({ band }: { band: PendingBand }) {
  const { exec, pending } = useAdminAction();
  const [gone, setGone] = React.useState(false);
  return (
    <AnimatePresence>
      {gone ? null : (
        <motion.article layout exit={{ opacity: 0, x: 80, transition: { duration: 0.25 } }} className="card relative overflow-hidden p-5">
          <span className="absolute inset-y-0 left-0 w-1" style={{ background: band.accentColor }} aria-hidden />
          <div className="flex items-start gap-4">
            <BandMark name={band.name} accentColor={band.accentColor} logoUrl={band.logoUrl} size={56} />
            <div className="min-w-0 flex-1">
              <Link href={`/admin/bands/${band.id}`} className="block truncate text-lg font-semibold hover:underline">
                {band.name}
              </Link>
              <p className="text-xs text-ink-3">
                {band.primaryGenre} · requested by {band.createdByName ?? "a member"} · {relativeTime(new Date(band.createdAt))}
              </p>
            </div>
          </div>
          <p className="mt-3 line-clamp-3 text-sm text-ink-2">{band.description}</p>
          <p className="label-mono mb-2 mt-4">Founders</p>
          <ul className="flex flex-wrap gap-2">
            {band.members.map((m) => (
              <li key={m.userId} className="flex items-center gap-2 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-sm">
                <Avatar name={m.displayName} src={m.avatarUrl} size="xs" />
                {m.displayName}
                {m.role === "leader" ? <Crown className="size-3.5 text-amber" aria-label="Leader" /> : null}
                {m.primaryRole ? <RoleIcon role={m.primaryRole} className="size-3.5 text-ink-3" animate={false} /> : null}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex gap-2">
            <Button
              size="lg"
              className="flex-1"
              loading={pending === "approve"}
              data-sound="success"
              onClick={async () => {
                const r = await exec("approve", () => decideBandAction(band.id, "approve"), { sound: "book" });
                if (r.ok) setGone(true);
              }}
            >
              <Check /> Approve band
            </Button>
            <ConfirmDialog
              title={`Reject ${band.name}?`}
              confirmLabel="Reject"
              tone="danger"
              reason={{ label: "Reason (sent to the founders)", required: true }}
              onConfirm={async (reason) => {
                const r = await exec("reject", () => decideBandAction(band.id, "reject", reason));
                if (r.ok) setGone(true);
                return r.ok;
              }}
              trigger={
                <Button variant="danger" size="lg">
                  <X /> <span className="hidden sm:inline">Reject</span>
                </Button>
              }
            />
          </div>
        </motion.article>
      )}
    </AnimatePresence>
  );
}

export function BandStatusActions({ bandId, name, status }: { bandId: string; name: string; status: string }) {
  const { exec, pending } = useAdminAction();
  return (
    <div className="flex flex-wrap gap-2">
      {status === "pending" ? (
        <>
          <Button loading={pending === "approve"} onClick={() => exec("approve", () => decideBandAction(bandId, "approve"), { sound: "book" })}>
            <Check /> Approve
          </Button>
          <ConfirmDialog
            title={`Reject ${name}?`}
            confirmLabel="Reject"
            tone="danger"
            reason={{ label: "Reason", required: true }}
            onConfirm={async (r) => (await exec("reject", () => decideBandAction(bandId, "reject", r))).ok}
            trigger={
              <Button variant="danger">
                <X /> Reject
              </Button>
            }
          />
        </>
      ) : null}
      {status === "approved" ? (
        <ConfirmDialog
          title={`Suspend ${name}?`}
          description="The band disappears from discovery and can’t book until reactivated."
          confirmLabel="Suspend band"
          tone="danger"
          reason={{ label: "Reason", required: true }}
          onConfirm={async (r) => (await exec("suspend", () => suspendBandAction(bandId, r))).ok}
          trigger={
            <Button variant="outline">
              <Pause /> Suspend
            </Button>
          }
        />
      ) : null}
      {status === "suspended" ? (
        <Button loading={pending === "reactivate"} onClick={() => exec("reactivate", () => reactivateBandAction(bandId))}>
          <Play /> Reactivate
        </Button>
      ) : null}
      {status !== "archived" && status !== "rejected" ? (
        <ConfirmDialog
          title={`Archive ${name}?`}
          description="Ends every membership. History and bookings are kept forever."
          confirmLabel="Archive band"
          tone="danger"
          reason={{ label: "Reason", required: true }}
          onConfirm={async (r) => (await exec("archive", () => archiveBandAction(bandId, r))).ok}
          trigger={
            <Button variant="danger">
              <Archive /> Archive
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

export function BandMembersAdmin({ bandId, members, editable }: { bandId: string; members: Member[]; editable: boolean }) {
  const { exec, pending } = useAdminAction();
  const [addRole, setAddRole] = React.useState<"member" | "co_leader">("member");
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {members.map((m) => (
          <li key={m.userId} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
            <Link href={`/admin/members/${m.userId}`} className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={m.displayName} src={m.avatarUrl} size="sm" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.displayName}</span>
                <span className="text-xs text-ink-3">
                  {m.primaryRole ? ROLE_LABELS[m.primaryRole as MusicalRole] : ""}
                </span>
              </span>
            </Link>
            <div className="flex items-center gap-2">
              <Badge tone={m.role === "leader" ? "solid" : m.role === "co_leader" ? "lime" : "neutral"} className="capitalize">
                {m.role === "leader" ? <Crown className="size-3" /> : null}
                {m.role.replace("_", "-")}
              </Badge>
              {editable && m.role !== "leader" ? (
                <>
                  <ConfirmDialog
                    title={`Make ${m.displayName} the leader?`}
                    description="The current leader becomes a co-leader."
                    confirmLabel="Change leader"
                    onConfirm={async () => (await exec(`lead:${m.userId}`, () => changeLeaderAction(bandId, m.userId))).ok}
                    trigger={
                      <Button size="sm" variant="ghost" aria-label={`Make ${m.displayName} leader`}>
                        <Crown />
                      </Button>
                    }
                  />
                  <ConfirmDialog
                    title={`Remove ${m.displayName} from the band?`}
                    confirmLabel="Remove"
                    tone="danger"
                    reason={{ label: "Reason (optional)" }}
                    onConfirm={async (r) => (await exec(`rm:${m.userId}`, () => adminRemoveMemberAction(bandId, m.userId, r || undefined))).ok}
                    trigger={
                      <Button size="sm" variant="ghost" aria-label={`Remove ${m.displayName}`} className="text-danger">
                        <UserMinus />
                      </Button>
                    }
                  />
                </>
              ) : null}
            </div>
          </li>
        ))}
        {members.length === 0 ? <li className="p-3 text-sm text-ink-3">No current members.</li> : null}
      </ul>
      {editable ? (
        <div className="space-y-2 rounded-2xl bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">Add a member</p>
            <Select aria-label="Role" value={addRole} onChange={(e) => setAddRole(e.target.value as "member" | "co_leader")} className="h-9 w-36 text-sm">
              <option value="member">Member</option>
              <option value="co_leader">Co-leader</option>
            </Select>
          </div>
          <MemberSearch
            search={(q) => searchBandCandidatesAction(bandId, q)}
            exclude={members.map((m) => m.userId)}
            onPick={(m) => void exec("add", () => adminAddMemberAction(bandId, m.userId, addRole), { success: `${m.displayName} added` })}
          />
          {pending === "add" ? <p className="text-xs text-ink-3">Adding…</p> : null}
        </div>
      ) : null}
    </div>
  );
}
