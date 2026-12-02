"use client";
import Link from "next/link";
import { Check, Inbox, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, Badge } from "@/components/ui/primitives";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { relativeTime } from "@/lib/time";
import { decideJoinRequestAction } from "@/server/actions/bands";
import type { BandInbox as InboxData } from "@/server/services/bands";
import { BandMark } from "./band-cover";
import { InvitationButtons, WithdrawRequestButton } from "./join-controls";
import { useBandAction } from "./use-action";

function RequestDecision({ id, name, bandName }: { id: string; name: string; bandName: string }) {
  const { exec, pending } = useBandAction();
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        loading={pending === "a"}
        data-sound="off"
        onClick={() => exec("a", () => decideJoinRequestAction(id, "accept"), { success: `${name} joined ${bandName} 🎉` })}
      >
        <Check /> Accept
      </Button>
      <Button
        size="sm"
        variant="secondary"
        loading={pending === "r"}
        onClick={() => exec("r", () => decideJoinRequestAction(id, "reject"), { success: "Request declined", sound: "close" })}
      >
        <X />
        <span className="sr-only sm:not-sr-only">Decline</span>
      </Button>
    </div>
  );
}

const roleText = (r: MusicalRole | null) => (r ? ROLE_LABELS[r] : null);

export function BandInbox({ inbox }: { inbox: InboxData }) {
  const count = inbox.invitations.length + inbox.requestsToDecide.length + inbox.myRequests.length;
  if (count === 0) return null;
  return (
    <section className="card overflow-hidden" aria-labelledby="inbox-title">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3.5">
        <Inbox className="size-4 text-lime-text" />
        <h2 id="inbox-title" className="font-semibold">
          Band inbox
        </h2>
        {inbox.total > 0 ? <Badge tone="coral">{inbox.total} waiting on you</Badge> : null}
      </div>
      <ul className="divide-y divide-line">
        {inbox.invitations.map((i) => (
          <li key={i.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
            <BandMark name={i.bandName} accentColor={i.accentColor} logoUrl={i.logoUrl} />
            <div className="min-w-0 flex-1 text-sm">
              <p>
                <b>{i.inviterName ?? "A band leader"}</b> invited you to{" "}
                <Link href={`/bands/${i.bandSlug}`} className="font-semibold underline decoration-lime-text underline-offset-4">
                  {i.bandName}
                </Link>
                {roleText(i.role) ? <> as {roleText(i.role)}</> : null}
              </p>
              {i.message ? <p className="mt-1 line-clamp-2 text-ink-2">“{i.message}”</p> : null}
              <p className="mt-0.5 text-xs text-ink-3">{relativeTime(new Date(i.createdAt))}</p>
            </div>
            <InvitationButtons invitationId={i.id} bandName={i.bandName} />
          </li>
        ))}
        {inbox.requestsToDecide.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
            <Avatar name={r.displayName} src={r.avatarUrl} />
            <div className="min-w-0 flex-1 text-sm">
              <p>
                <Link href={`/members/${r.userId}`} className="font-semibold hover:underline">
                  {r.displayName}
                </Link>{" "}
                wants to join <b>{r.bandName}</b>
                {roleText(r.desiredRole ?? r.primaryRole) ? <> · {roleText(r.desiredRole ?? r.primaryRole)}</> : null}
              </p>
              {r.message ? <p className="mt-1 line-clamp-2 text-ink-2">“{r.message}”</p> : null}
              <p className="mt-0.5 text-xs text-ink-3">{relativeTime(new Date(r.createdAt))}</p>
            </div>
            <RequestDecision id={r.id} name={r.displayName} bandName={r.bandName} />
          </li>
        ))}
        {inbox.myRequests.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
            <BandMark name={r.bandName} accentColor={r.accentColor} logoUrl={r.logoUrl} />
            <div className="min-w-0 flex-1 text-sm">
              <p>
                You asked to join{" "}
                <Link href={`/bands/${r.bandSlug}`} className="font-semibold hover:underline">
                  {r.bandName}
                </Link>
              </p>
              <p className="mt-0.5 text-xs text-ink-3">Waiting for the leader · {relativeTime(new Date(r.createdAt))}</p>
            </div>
            <WithdrawRequestButton requestId={r.id} />
          </li>
        ))}
      </ul>
    </section>
  );
}
