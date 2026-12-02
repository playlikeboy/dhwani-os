import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Settings2 } from "lucide-react";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { getMeeting, type MeetingDetail } from "@/server/services/meetings";
import { requireMember } from "@/server/session";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Agenda, MeetingHero } from "@/components/meetings/meeting-hero";
import { MeetingRsvp } from "@/components/meetings/rsvp-segment";
import { MeetingIcsButton } from "@/components/meetings/meeting-ics-button";
import { formatDateTime } from "@/lib/time";

async function load(id: string): Promise<MeetingDetail> {
  const actor = await requireMember();
  try {
    return await getMeeting(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  try {
    return { title: (await load((await params).id)).title };
  } catch {
    return { title: "Meeting" };
  }
}

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const m = await load((await params).id);
  if (m.status === "draft") notFound();
  const wasUpdated = m.publishedAt && m.updatedAt.getTime() - m.publishedAt.getTime() > 60_000;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/meetings" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
          <ArrowLeft className="size-4" /> Meetings
        </Link>
        {m.canManage ? (
          <Button asChild variant="ghost" size="sm">
            <Link href={`/admin/meetings/${m.id}`}>
              <Settings2 /> Manage
            </Link>
          </Button>
        ) : null}
      </div>

      {m.status === "cancelled" ? (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm">
          <strong className="text-danger">This meeting was cancelled.</strong> {m.cancelReason}
        </div>
      ) : wasUpdated && !m.isOver ? (
        <div className="rounded-2xl border border-amber/30 bg-amber/10 p-3 text-sm text-ink-2">
          Updated {formatDateTime(m.updatedAt)}
          {m.version > 1 ? " — the time changed since it was first announced." : "."}
        </div>
      ) : null}

      <MeetingHero m={m} />

      {m.status === "scheduled" && !m.isOver ? (
        <Card className="p-4 sm:p-5">
          <p className="label-mono mb-3">// are you coming?</p>
          {m.canRsvp ? (
            <MeetingRsvp meetingId={m.id} initial={m.myRsvp} />
          ) : (
            <p className="text-sm text-ink-3">RSVPs are open to invited, active members.</p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="font-mono text-xs text-ink-3">
              <span className="text-lime-text">{m.counts.going} going</span> · {m.counts.maybe} maybe · {m.counts.invited} invited
            </p>
            <MeetingIcsButton
              meeting={{
                id: m.id,
                version: m.version,
                title: m.title,
                startsAt: m.startsAt.toISOString(),
                endsAt: m.endsAt.toISOString(),
                location: m.location,
                agenda: m.agenda,
              }}
            />
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader eyebrow="// setlist" title="Agenda" />
        <div className="p-4">
          {m.agenda ? <Agenda text={m.agenda} /> : <p className="px-1 text-sm text-ink-3">The agenda will be shared soon.</p>}
        </div>
      </Card>
      {m.description ? (
        <Card>
          <CardHeader eyebrow="// notes" title="About this meeting" />
          <p className="whitespace-pre-wrap p-5 pt-3 text-[15px] leading-relaxed text-ink-2">{m.description}</p>
        </Card>
      ) : null}
      <p className="px-1 text-xs text-ink-3">Called by {m.createdByName}</p>
    </div>
  );
}
