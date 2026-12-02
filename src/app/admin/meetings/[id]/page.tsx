import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BellRing, Eye } from "lucide-react";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { getMeeting, listBandsForMeetings, meetingParticipantPicks, type MeetingDetail } from "@/server/services/meetings";
import { requireAdmin } from "@/server/session";
import { Avatar, Badge, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { AdminMeetingActions } from "@/components/meetings/admin-meeting-manager";
import { Agenda, MeetingHero, RsvpStats } from "@/components/meetings/meeting-hero";
import { MEETING_STATUS_TONE, RSVP_LABELS } from "@/components/meetings/labels";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Meeting" };

const offsetLabel = (m: number) => (m % 1440 === 0 ? `${m / 1440}d before` : m % 60 === 0 ? `${m / 60}h before` : `${m}m before`);

export default async function AdminMeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin("meetings.manage");
  const { id } = await params;
  let m: MeetingDetail;
  try {
    m = await getMeeting(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const [bands, picks] = await Promise.all([listBandsForMeetings(db, actor), meetingParticipantPicks(db, actor, id)]);
  const now = Date.now();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/admin/meetings" className="inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
          <ArrowLeft className="size-4" /> Meetings
        </Link>
        <div className="flex items-center gap-2">
          <Badge tone={MEETING_STATUS_TONE[m.status]} className="uppercase">
            {m.status}
          </Badge>
          {m.status !== "draft" ? (
            <Link href={`/meetings/${m.id}`} className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
              <Eye className="size-4" /> Member view
            </Link>
          ) : null}
        </div>
      </div>

      <MeetingHero m={m} />

      {m.status === "cancelled" ? (
        <div className="rounded-2xl border border-danger/30 bg-danger/10 p-4 text-sm">
          <strong className="text-danger">Cancelled</strong> {m.cancelledAt ? `on ${formatDateTime(m.cancelledAt)}` : null} — {m.cancelReason}
        </div>
      ) : null}

      <AdminMeetingActions
        meeting={{
          id: m.id,
          status: m.status,
          startsAt: m.startsAt.toISOString(),
          endsAt: m.endsAt.toISOString(),
          started: m.startsAt.getTime() <= now,
        }}
        bands={bands}
        form={{
          id: m.id,
          title: m.title,
          description: m.description,
          type: m.type,
          location: m.location,
          agenda: m.agenda,
          attachmentUrl: m.attachmentUrl,
          audience: m.audience,
          bandId: m.bandId,
          mandatory: m.mandatory,
          isDraft: m.status === "draft",
          participants: picks,
        }}
      />

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="// rsvp" title="Who’s coming" />
            <div className="p-5">
              <RsvpStats counts={m.counts} />
            </div>
          </Card>
          <Card>
            <CardHeader eyebrow="// setlist" title="Agenda" />
            <div className="p-4">
              {m.agenda ? <Agenda text={m.agenda} /> : <p className="px-1 text-sm text-ink-3">No agenda yet. Add one with Edit.</p>}
              {m.description ? <p className="mt-4 whitespace-pre-wrap px-1 text-sm text-ink-2">{m.description}</p> : null}
            </div>
          </Card>
        </div>
        <div className="space-y-5">
          <Card>
            <CardHeader eyebrow="// guest list" title={`Participants · ${m.participants?.length ?? 0}`} />
            {m.participants && m.participants.length > 0 ? (
              <ul className="max-h-[28rem] space-y-0.5 overflow-auto p-3">
                {m.participants.map((p) => (
                  <li key={p.userId} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-2">
                    <Avatar name={p.name} src={p.image} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                    {p.rsvp ? (
                      <Badge tone={p.rsvp === "going" ? "lime" : p.rsvp === "maybe" ? "amber" : "neutral"}>{RSVP_LABELS[p.rsvp]}</Badge>
                    ) : (
                      <span className="text-xs text-ink-3">No reply</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title="Nobody invited yet" description="Check the audience before publishing." className="py-8" />
            )}
          </Card>
          <Card>
            <CardHeader eyebrow="// automation" title="Reminders" />
            <ul className="space-y-1 p-4 text-sm">
              {(m.reminders ?? []).length === 0 ? (
                <li className="text-ink-3">{m.status === "draft" ? "Scheduled when you publish." : "No reminders pending."}</li>
              ) : (
                m.reminders!.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <BellRing className="size-4 text-ink-3" />
                    <span className="flex-1">
                      {offsetLabel(r.offsetMinutes)} · <span className="text-ink-3">{formatDateTime(r.sendAt)}</span>
                      {r.meetingVersion !== m.version ? <span className="text-ink-3"> · old time</span> : null}
                    </span>
                    <Badge tone={r.status === "sent" ? "lime" : r.status === "pending" ? "amber" : "neutral"}>{r.status}</Badge>
                  </li>
                ))
              )}
            </ul>
          </Card>
          <p className="px-1 text-xs text-ink-3">
            Created by {m.createdByName}
            {m.publishedAt ? ` · published ${formatDateTime(m.publishedAt)}` : ""} · v{m.version}
          </p>
        </div>
      </div>
    </div>
  );
}
