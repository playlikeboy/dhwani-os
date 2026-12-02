"use client";
import { dayLong } from "@/components/calendar/types";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarPlus,
  Check,
  CircleSlash,
  Clock,
  Guitar,
  MapPin,
  Pencil,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { Equalizer, RoleIcon, SuccessBurst } from "@/components/music/art";
import {
  cancelBookingAction,
  checkInAction,
  decideBookingAction,
  markCompletedAction,
  markNoShowAction,
  modifyBookingAction,
  setAttendanceAction,
} from "@/server/actions/bookings";
import type { ActionResult } from "@/server/errors";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/validation/booking";
import {
  formatDateTime,
  formatDuration,
  formatHm,
  formatTime,
  fromLocal,
  localDateOf,
  relativeTime,
  toLocalParts,
} from "@/lib/time";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./booking-card";
import { CheckInPanel } from "./check-in-panel";
import { downloadIcs } from "./ics";

export type BookingDetailData = {
  id: string;
  title: string;
  type: "individual" | "band";
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  purpose: string | null;
  notes: string | null;
  requestedEquipment: string | null;
  cancelReason: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  createdByAdmin: boolean;
  room: { id: string; name: string; location: string | null };
  band: { id: string; name: string; slug: string } | null;
  requester: { userId: string | null; displayName: string; image: string | null };
  participants: Array<{
    userId: string;
    displayName: string;
    image: string | null;
    primaryRole: string | null;
    attended: boolean;
    method: "check_in" | "admin" | null;
    checkedInAt: Date | null;
  }>;
  participantCount: number;
  events: Array<{
    id: string;
    action: string;
    fromStatus: BookingStatus | null;
    toStatus: BookingStatus | null;
    reason: string | null;
    createdAt: Date;
    actorName: string | null;
  }>;
  viewer: { isOwner: boolean; isParticipant: boolean; canCancel: boolean; canCheckIn: boolean; hasCheckedIn: boolean; canManage: boolean };
};

const ACTION_LABEL: Record<string, string> = {
  created: "Booked",
  create: "Booked",
  approved: "Approved",
  approve: "Approved",
  declined: "Declined",
  decline: "Declined",
  cancelled: "Cancelled",
  cancel: "Cancelled",
  modified: "Rescheduled / edited",
  modify: "Rescheduled / edited",
  check_in: "Checked in",
  checked_in: "Checked in",
  attendance: "Attendance updated",
  attendance_marked: "Attendance marked",
  attendance_removed: "Attendance removed",
  completed: "Completed",
  no_show: "Marked no-show",
  expired: "Expired",
  created_by_admin: "Booked by an admin",
  cancelled_by_admin: "Cancelled by an admin",
  rescheduled: "Rescheduled",
  marked_completed: "Marked completed",
  marked_no_show: "Marked no-show",
  auto_completed: "Completed (auto)",
  auto_no_show: "No-show (nobody checked in)",
  auto_expired: "Expired before approval",
};
const label = (a: string) => ACTION_LABEL[a] ?? a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function useMutate() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const exec = async <T,>(key: string, fn: () => Promise<ActionResult<T>>, success?: string) => {
    setBusy(key);
    try {
      const res = await fn();
      if (!res.ok) {
        play("error");
        toast.error(res.error);
        return null;
      }
      play("success");
      if (success ?? res.message) toast.success(success ?? res.message);
      router.refresh();
      return res.data;
    } finally {
      setBusy(null);
    }
  };
  return { busy, exec };
}

function ModifyDialog({ b }: { b: BookingDetailData }) {
  const { busy, exec } = useMutate();
  const [open, setOpen] = React.useState(false);
  const [title, setTitle] = React.useState(b.title);
  const [date, setDate] = React.useState(localDateOf(b.startsAt));
  const [start, setStart] = React.useState(formatHm(toLocalParts(b.startsAt).minuteOfDay));
  const [duration, setDuration] = React.useState(b.durationMinutes);
  const [h, m] = start.split(":").map(Number);
  const startsAt = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(h) ? fromLocal(date, (h ?? 0) * 60 + (m ?? 0)) : null;
  const endsAt = startsAt ? new Date(startsAt.getTime() + duration * 60000) : null;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="outline" size="sm">
          <Pencil /> Modify
        </Button>
      }
      title="Modify booking"
      description="Times are checked against opening hours and other bookings."
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            loading={busy === "modify"}
            disabled={!startsAt}
            onClick={async () => {
              const ok = await exec("modify", () =>
                modifyBookingAction(b.id, { title, startsAt: startsAt!.toISOString(), endsAt: endsAt!.toISOString() }),
              );
              if (ok) setOpen(false);
            }}
          >
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Start (IST)">
            <Input type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
        </div>
        <Field label="Length">
          <Select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {[30, 45, 60, 90, 120, 150, 180, 240, 300, 360].map((d) => (
              <option key={d} value={d}>
                {formatDuration(d)}
              </option>
            ))}
          </Select>
        </Field>
        {startsAt && endsAt ? (
          <p className="text-sm text-ink-2">
            New slot: {dayLong(startsAt)}, {formatTime(startsAt)} – {formatTime(endsAt)}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

export function BookingDetailView({ b, initialCode }: { b: BookingDetailData; initialCode?: string }) {
  const { busy, exec } = useMutate();
  const [checkedIn, setCheckedIn] = React.useState(false);
  const now = new Date();
  const live = b.status === "confirmed" && b.startsAt <= now && b.endsAt > now;
  const started = b.startsAt <= now;
  const attendedCount = b.participants.filter((p) => p.attended).length;
  const terminal = b.status === "cancelled" || b.status === "declined";

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        {/* Hero */}
        <Card className={cn("grain overflow-hidden p-5 sm:p-7", live && "border-lime-text/60 glow-lime")}>
          <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-lime/15 blur-3xl" />
          <div className="relative flex flex-wrap items-center gap-2">
            {live ? (
              <Badge tone="solid">
                <Equalizer bars={3} className="h-2.5" /> In session now
              </Badge>
            ) : (
              <StatusBadge status={b.status} />
            )}
            <Badge tone="outline">{b.type === "band" ? "Band rehearsal" : "Individual"}</Badge>
            {b.createdByAdmin ? (
              <Badge tone="coral">
                <ShieldCheck className="size-3" /> Booked by admin
              </Badge>
            ) : null}
          </div>
          <h1 className={cn("relative mt-3 text-3xl font-semibold leading-tight sm:text-4xl", terminal && "line-through decoration-2 decoration-ink-3")}>
            {b.title}
          </h1>
          <div className="relative mt-4 grid gap-2 text-sm text-ink-2 sm:grid-cols-2">
            <p className="flex items-center gap-2">
              <Clock className="size-4 text-ink-3" />
              <span>
                {dayLong(b.startsAt)}
                <br />
                <b className="text-ink">
                  {formatTime(b.startsAt)} – {formatTime(b.endsAt)}
                </b>{" "}
                · {formatDuration(b.durationMinutes)}
                {localDateOf(b.startsAt) !== localDateOf(new Date(b.endsAt.getTime() - 1)) ? " · ends next day" : ""}
              </span>
            </p>
            <p className="flex items-center gap-2">
              <MapPin className="size-4 text-ink-3" />
              <span>
                {b.room.name}
                {b.room.location ? <span className="block text-ink-3">{b.room.location}</span> : null}
              </span>
            </p>
            {b.band ? (
              <p className="flex items-center gap-2">
                <Guitar className="size-4 text-ink-3" />
                <Link href={`/bands/${b.band.slug}`} className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-lime-text">
                  {b.band.name}
                </Link>
              </p>
            ) : null}
            {b.purpose ? <p className="flex items-center gap-2">♪ {b.purpose}</p> : null}
          </div>
          {!terminal && b.startsAt > now ? (
            <p className="relative mt-4 font-display text-lg font-semibold text-lime-text">Starts {relativeTime(b.startsAt, now)}</p>
          ) : null}
          {b.cancelReason ? (
            <p className="relative mt-3 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <span className="text-ink-3">Reason:</span> {b.cancelReason}
            </p>
          ) : null}
          <div className="relative mt-5 flex flex-wrap gap-2">
            {!terminal ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  downloadIcs({ id: b.id, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt, location: b.room.name, url: window.location.href })
                }
              >
                <CalendarPlus /> Add to calendar
              </Button>
            ) : null}
            {b.viewer.canCancel ? (
              <ConfirmDialog
                trigger={
                  <Button variant="danger" size="sm">
                    <X /> Cancel booking
                  </Button>
                }
                title="Cancel this booking?"
                description="Everyone in the session will be notified and the slot opens up for others."
                confirmLabel="Cancel booking"
                tone="danger"
                reason={{ label: "Reason (optional)", placeholder: "Exams, sick, band swap…" }}
                onConfirm={async (reason) => Boolean(await exec("cancel", () => cancelBookingAction(b.id, reason || null)))}
              />
            ) : null}
          </div>
        </Card>

        {/* Check-in */}
        {b.viewer.canCheckIn && !checkedIn ? (
          <Card className="border-lime-text/50 p-5">
            <p className="label-mono flex items-center gap-1.5 !text-lime-text">
              <Equalizer bars={3} className="h-3" /> check-in is open
            </p>
            <h2 className="mt-1 text-xl font-semibold">You in the room?</h2>
            <p className="mb-4 mt-1 text-sm text-ink-2">Scan the QR on the room wall or type its code — that’s what counts toward your activity graph.</p>
            <CheckInPanel
              busy={busy === "checkin"}
              initialCode={initialCode}
              onSubmit={async (code) => {
                const r = await exec("checkin", () => checkInAction(b.id, code), "You’re checked in. Play loud!");
                if (r) setCheckedIn(true);
              }}
            />
          </Card>
        ) : null}
        {checkedIn || (b.viewer.hasCheckedIn && live) ? (
          <Card className="p-6 text-center">
            <SuccessBurst className="scale-75" />
            <p className="mt-2 font-display text-xl font-semibold">Checked in — this session counts!</p>
          </Card>
        ) : null}

        {/* People */}
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Who’s playing</h2>
            <span className="text-sm text-ink-3">
              {started && !terminal ? `${attendedCount}/${b.participantCount} attended` : `${b.participantCount} ${b.participantCount === 1 ? "person" : "people"}`}
            </span>
          </div>
          {b.participants.length === 0 ? (
            <p className="text-sm text-ink-3">Participant details are private for this session.</p>
          ) : (
            <ul className="divide-y divide-line">
              {b.participants.map((p) => (
                <li key={p.userId} className="flex items-center gap-3 py-2.5">
                  <Link href={`/members/${p.userId}`} className="relative">
                    <Avatar name={p.displayName} src={p.image} />
                    {p.attended ? (
                      <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-lime text-lime-ink ring-2 ring-surface">
                        <Check className="size-2.5" strokeWidth={3} />
                      </span>
                    ) : null}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {p.displayName}
                      {b.requester.userId === p.userId ? <span className="ml-1.5 text-xs text-ink-3">· booked it</span> : null}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-ink-3">
                      {p.primaryRole ? (
                        <>
                          <RoleIcon role={p.primaryRole} className="size-3.5" animate={false} />
                          {ROLE_LABELS[p.primaryRole as MusicalRole] ?? p.primaryRole}
                        </>
                      ) : null}
                      {p.attended && p.checkedInAt ? (
                        <span className="ml-1">
                          · {p.method === "admin" ? "confirmed by admin" : `checked in ${formatTime(p.checkedInAt)}`}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  {b.viewer.canManage && started && !terminal ? (
                    <Switch
                      checked={p.attended}
                      aria-label={`${p.displayName} attended`}
                      disabled={busy !== null}
                      onCheckedChange={(v) => void exec(`att-${p.userId}`, () => setAttendanceAction(b.id, p.userId, v))}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {b.notes || b.requestedEquipment ? (
          <Card className="space-y-3 p-5 text-sm">
            {b.requestedEquipment ? (
              <div>
                <p className="label-mono mb-1">gear requested</p>
                <p className="text-ink-2">{b.requestedEquipment}</p>
              </div>
            ) : null}
            {b.notes ? (
              <div>
                <p className="label-mono mb-1">notes</p>
                <p className="whitespace-pre-wrap text-ink-2">{b.notes}</p>
              </div>
            ) : null}
          </Card>
        ) : null}
      </div>

      <aside className="min-w-0 space-y-5">
        {b.viewer.canManage ? (
          <Card className="border-coral/40 p-5">
            <p className="label-mono mb-3 flex items-center gap-1.5 !text-coral">
              <ShieldCheck className="size-3.5" /> admin controls
            </p>
            <div className="flex flex-wrap gap-2">
              {b.status === "pending" ? (
                <>
                  <Button size="sm" loading={busy === "approve"} onClick={() => void exec("approve", () => decideBookingAction(b.id, "approve"))}>
                    <ThumbsUp /> Approve
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button size="sm" variant="danger">
                        <ThumbsDown /> Decline
                      </Button>
                    }
                    title="Decline this request?"
                    confirmLabel="Decline"
                    tone="danger"
                    reason={{ label: "Reason for the member", required: true }}
                    onConfirm={async (r) => Boolean(await exec("decline", () => decideBookingAction(b.id, "decline", r)))}
                  />
                </>
              ) : null}
              {(b.status === "pending" || b.status === "confirmed") && b.endsAt > now ? <ModifyDialog b={b} /> : null}
              {started && (b.status === "confirmed" || b.status === "no_show") ? (
                <Button size="sm" variant="outline" loading={busy === "complete"} onClick={() => void exec("complete", () => markCompletedAction(b.id))}>
                  <UserCheck /> Mark completed
                </Button>
              ) : null}
              {started && (b.status === "confirmed" || b.status === "completed") ? (
                <ConfirmDialog
                  trigger={
                    <Button size="sm" variant="outline">
                      <CircleSlash /> No-show
                    </Button>
                  }
                  title="Mark as no-show?"
                  description="Attendance and any activity credit from this session will be removed."
                  confirmLabel="Mark no-show"
                  tone="coral"
                  onConfirm={async () => Boolean(await exec("noshow", () => markNoShowAction(b.id)))}
                />
              ) : null}
            </div>
            <p className="mt-3 text-xs text-ink-3">Use the switches beside each participant to confirm attendance.</p>
          </Card>
        ) : null}

        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">Timeline</h2>
          {b.events.length === 0 ? (
            <p className="text-sm text-ink-3">Booked {formatDateTime(b.createdAt)}.</p>
          ) : (
            <ol className="relative space-y-4 border-l border-line pl-5">
              {b.events.map((e, i) => (
                <li key={e.id} className="relative animate-rise" style={{ animationDelay: `${i * 50}ms` }}>
                  <span
                    className={cn(
                      "absolute -left-[1.6rem] top-1 size-3 rounded-full ring-4 ring-surface",
                      e.toStatus === "cancelled" || e.toStatus === "declined"
                        ? "bg-danger"
                        : e.toStatus === "no_show"
                          ? "bg-coral"
                          : e.toStatus === "pending"
                            ? "bg-amber"
                            : "bg-lime-text",
                    )}
                  />
                  <p className="text-sm font-medium">
                    {label(e.action)}
                    {e.toStatus && e.toStatus !== e.fromStatus ? (
                      <span className="ml-1.5 text-xs font-normal text-ink-3">→ {BOOKING_STATUS_LABELS[e.toStatus]}</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-ink-3">
                    {formatDateTime(e.createdAt)}
                    {e.actorName ? ` · ${e.actorName}` : " · system"}
                  </p>
                  {e.reason ? <p className="mt-0.5 text-xs text-ink-2">“{e.reason}”</p> : null}
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card className="flex items-center gap-3 p-4">
          <Avatar name={b.requester.displayName} src={b.requester.image} />
          <div className="min-w-0 text-sm">
            <p className="label-mono">booked by</p>
            {b.requester.userId ? (
              <Link href={`/members/${b.requester.userId}`} className="font-medium hover:underline">
                {b.requester.displayName}
              </Link>
            ) : (
              <p className="font-medium">{b.requester.displayName}</p>
            )}
          </div>
        </Card>
      </aside>
    </div>
  );
}
