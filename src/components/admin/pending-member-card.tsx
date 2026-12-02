"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { Avatar, BatchBadge, Badge } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import { ACADEMIC_YEARS, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { relativeTime } from "@/lib/time";
import { batchBadge } from "@/lib/utils";
import { approveMemberAction, rejectMemberAction } from "@/server/actions/admin-members";
import { useAdminAction } from "./use-admin-action";

export type PendingMember = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  rollNo: string | null;
  department: string | null;
  entryYear: number | null;
  academicYear: number | null;
  primaryRole: string | null;
  secondaryRoles: string[];
  instruments: string[];
  genres: string[];
  bio: string | null;
  appliedAt: Date | null;
};

export function PendingMemberCard({ m }: { m: PendingMember }) {
  const { exec, pending } = useAdminAction();
  const [gone, setGone] = React.useState<null | "approved" | "rejected">(null);
  const year = ACADEMIC_YEARS.find((y) => y.value === m.academicYear)?.label;
  return (
    <AnimatePresence>
      {gone ? null : (
        <motion.article
          layout
          exit={{ opacity: 0, x: 80, scale: 0.95, transition: { duration: 0.25 } }}
          className="card relative overflow-hidden p-5"
        >
          <span className="absolute inset-y-0 left-0 w-1 bg-amber" aria-hidden />
          <div className="flex items-start gap-4">
            <Avatar name={m.name} src={m.image} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/admin/members/${m.userId}`} className="truncate text-lg font-semibold hover:underline">
                  {m.name}
                </Link>
                <BatchBadge value={batchBadge(m.entryYear)} />
              </div>
              <p className="truncate text-sm text-ink-3">{m.email}</p>
              <p className="mt-0.5 text-xs text-ink-3">Applied {m.appliedAt ? relativeTime(m.appliedAt) : "—"}</p>
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl bg-surface-2 p-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="label-mono !text-[10px]">Roll no</dt>
              <dd className="font-mono font-semibold">{m.rollNo ?? "—"}</dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Branch</dt>
              <dd className="truncate">{m.department ?? "—"}</dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Joined</dt>
              <dd>{m.entryYear ?? "—"}</dd>
            </div>
            <div>
              <dt className="label-mono !text-[10px]">Year</dt>
              <dd>{year ?? "—"}</dd>
            </div>
          </dl>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {m.primaryRole ? (
              <Badge tone="solid" className="gap-1.5 py-1">
                <RoleIcon role={m.primaryRole} className="size-3.5" />
                {ROLE_LABELS[m.primaryRole as MusicalRole] ?? m.primaryRole}
              </Badge>
            ) : null}
            {m.secondaryRoles.map((r) => (
              <Badge key={r}>{ROLE_LABELS[r as MusicalRole] ?? r}</Badge>
            ))}
            {m.instruments.map((i) => (
              <Badge key={i} tone="sage">
                {i}
              </Badge>
            ))}
            {m.genres.map((g) => (
              <Badge key={g} tone="outline">
                {g}
              </Badge>
            ))}
          </div>
          {m.bio ? <p className="mt-3 line-clamp-2 text-sm text-ink-2">“{m.bio}”</p> : null}

          <div className="mt-5 flex gap-2">
            <Button
              className="flex-1"
              size="lg"
              loading={pending === "approve"}
              data-sound="success"
              onClick={async () => {
                const r = await exec("approve", () => approveMemberAction(m.userId), { success: `${m.name} is in 🎶` });
                if (r.ok) setGone("approved");
              }}
            >
              <Check /> Approve
            </Button>
            <ConfirmDialog
              title={`Reject ${m.name}?`}
              description="They’ll be told their application wasn’t approved. You can approve them later."
              confirmLabel="Reject application"
              tone="danger"
              reason={{ label: "Reason (shared with the applicant)", required: true, placeholder: "e.g. Not a BIT Mesra student" }}
              onConfirm={async (reason) => {
                const r = await exec("reject", () => rejectMemberAction(m.userId, reason));
                if (r.ok) setGone("rejected");
                return r.ok;
              }}
              trigger={
                <Button variant="danger" size="lg" aria-label={`Reject ${m.name}`}>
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
