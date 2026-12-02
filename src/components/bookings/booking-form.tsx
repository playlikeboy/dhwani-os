"use client";
import { dayLong } from "@/components/calendar/types";
import * as React from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle, CalendarClock, CalendarPlus, Guitar, Moon, Music2, ShieldCheck, User } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Select, SwitchRow, Textarea } from "@/components/ui/form";
import { Badge } from "@/components/ui/primitives";
import { BOOKING_PURPOSES } from "@/lib/constants";
import { mergeWindows, overridesForDate, windowsForDate, type DateOverride } from "@/lib/availability";
import {
  addDays,
  formatDuration,
  formatHm,
  formatTime,
  fromLocal,
  localDateOf,
  toLocalParts,
  type LocalDate,
} from "@/lib/time";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { createBookingAction, getBookingContextAction } from "@/server/actions/bookings";
import { selectionProblem } from "@/components/calendar/time-grid";
import type { ScheduleData, Windows } from "@/components/calendar/types";
import { MemberPicker, type PickedMember } from "./member-picker";
import type { BookedSummary } from "./booking-success";

export type BookingRulesFull = {
  defaultDurationMinutes: number;
  slotIncrementMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  dailyLimit: number;
  weeklyLimit: number;
  maxAdvanceDays: number;
  minNoticeMinutes: number;
  cancellationCutoffMinutes: number;
  bufferMinutes: number;
  requireApproval: boolean;
  maxParticipants: number;
};

export type Quota = {
  date: string;
  dailyUsed: number;
  dailyLimit: number;
  dailyRemaining: number;
  weeklyUsed: number;
  weeklyLimit: number;
  weeklyRemaining: number;
};

export type BookingFormContext = {
  rules: BookingRulesFull;
  bands: Array<{ id: string; name: string; slug: string; role: string; accentColor: string }>;
  quota: Quota;
  canBook: boolean;
  blockedReason: string | null;
  canManage: boolean;
  windows: Windows;
  overrides?: DateOverride[];
  latestDate: LocalDate;
  roomId: string | null;
  roomName: string | null;
};

const formSchema = z.object({
  type: z.enum(["individual", "band"]),
  bandId: z.string().optional(),
  title: z.string().trim().min(2, "Give the session a title").max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  startMinute: z.coerce.number().int().min(0).max(1439),
  duration: z.coerce.number().int().min(15).max(1440),
  purpose: z.string().min(1).max(60),
  notes: z.string().max(500).optional(),
  requestedEquipment: z.string().max(300).optional(),
});
type FormValues = z.infer<typeof formSchema>;

const DURATIONS = [30, 60, 90, 120, 150, 180, 240, 360, 480, 720, 1440];

export function BookingForm({
  ctx,
  userName,
  initial,
  schedule,
  admin,
  onBooked,
  onConflict,
  onDateChange,
  compact,
}: {
  ctx: BookingFormContext;
  userName: string;
  initial?: { start?: Date; end?: Date; bandId?: string | null; date?: LocalDate };
  /** Live schedule for instant client-side validation (server re-validates). */
  schedule?: ScheduleData;
  /** Admin create-on-behalf mode. */
  admin?: boolean;
  onBooked: (b: BookedSummary) => void;
  onConflict?: () => void;
  onDateChange?: (d: LocalDate) => void;
  compact?: boolean;
}) {
  const r = ctx.rules;
  const now = React.useMemo(() => new Date(), []);
  const initBand = initial?.bandId && ctx.bands.some((b) => b.id === initial.bandId) ? initial.bandId : undefined;
  const initDate = initial?.start ? localDateOf(initial.start) : (initial?.date ?? localDateOf(new Date(now.getTime() + r.minNoticeMinutes * 60000)));
  const initStart = initial?.start ? toLocalParts(initial.start).minuteOfDay : 17 * 60 + 30;
  const initDuration =
    initial?.start && initial?.end
      ? Math.round((initial.end.getTime() - initial.start.getTime()) / 60000)
      : r.defaultDurationMinutes;

  const [participants, setParticipants] = React.useState<PickedMember[]>([]);
  const [behalf, setBehalf] = React.useState<PickedMember[]>([]);
  const [override, setOverride] = React.useState(false);
  const [quota, setQuota] = React.useState<Quota>(ctx.quota);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as never,
    defaultValues: {
      type: initBand ? "band" : "individual",
      bandId: initBand ?? ctx.bands[0]?.id,
      title: initBand ? `${ctx.bands.find((b) => b.id === initBand)?.name} rehearsal` : `Practice — ${userName}`,
      date: initDate,
      startMinute: initStart - (initStart % r.slotIncrementMinutes),
      duration: initDuration,
      purpose: initBand ? "Rehearsal" : "Practice",
      notes: "",
      requestedEquipment: "",
    },
  });
  const { register, control, watch, setValue, handleSubmit, formState, getFieldState } = form;
  const v = watch();

  // Smart title follows the type / band until the user edits it.
  React.useEffect(() => {
    if (getFieldState("title").isDirty) return;
    const band = ctx.bands.find((b) => b.id === v.bandId);
    const who = admin && behalf[0] ? behalf[0].displayName : userName;
    setValue("title", v.type === "band" && band ? `${band.name} rehearsal` : `Practice — ${who}`);
    setValue("purpose", v.type === "band" ? "Rehearsal" : "Practice");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.type, v.bandId, behalf]);

  // Quota follows the chosen date.
  React.useEffect(() => {
    onDateChange?.(v.date as LocalDate);
    if (admin || v.date === quota.date) return;
    let live = true;
    getBookingContextAction(v.date as LocalDate).then((res) => {
      if (live && res.ok) setQuota(res.data.quota);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.date]);

  const startsAt = fromLocal(v.date as LocalDate, Number(v.startMinute));
  const endsAt = new Date(startsAt.getTime() + Number(v.duration) * 60000);
  const endsNextDay = localDateOf(new Date(endsAt.getTime() - 1)) !== v.date;
  const problem =
    schedule && !override
      ? selectionProblem(
          { start: startsAt, end: endsAt },
          { windows: ctx.windows, overrides: ctx.overrides, rules: r, now: new Date(), latestDate: ctx.latestDate, data: schedule },
        )
      : null;

  const merged = React.useMemo(() => mergeWindows(ctx.windows), [ctx.windows]);
  const dayOverrides = React.useMemo(() => overridesForDate(v.date as LocalDate, ctx.overrides ?? []), [v.date, ctx.overrides]);
  const openIntervals = React.useMemo(
    () => windowsForDate(v.date as LocalDate, ctx.windows, ctx.overrides ?? [], merged),
    [v.date, ctx.windows, ctx.overrides, merged],
  );
  const startOptions: Array<{ m: number; open: boolean }> = [];
  for (let m = 0; m < 1440; m += r.slotIncrementMinutes) {
    startOptions.push({ m, open: openIntervals.some(([s, e]) => s <= m && m < e) });
  }
  const durations = [...new Set([...DURATIONS, initDuration])]
    .filter((d) => (admin && override) || (d >= r.minDurationMinutes && d <= r.maxDurationMinutes))
    .sort((a, b) => a - b);
  const dates = Array.from({ length: r.maxAdvanceDays + 1 }, (_, i) => addDays(localDateOf(now), i));
  if (!dates.includes(v.date as LocalDate)) dates.unshift(v.date as LocalDate);

  const blocked = !ctx.canBook && !admin;
  const noBands = ctx.bands.length === 0;

  const onSubmit = handleSubmit(async (values) => {
    if (admin && behalf.length === 0) {
      play("error");
      toast.error("Pick the member you’re booking for.");
      return;
    }
    const payload = {
      roomId: ctx.roomId ?? undefined,
      title: values.title,
      type: values.type,
      bandId: values.type === "band" ? values.bandId : null,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      purpose: values.purpose,
      notes: values.notes || null,
      requestedEquipment: values.requestedEquipment || null,
      participantIds: participants.map((p) => p.userId),
      ...(admin ? { onBehalfOf: behalf[0]!.userId, override } : {}),
    };
    const res = await createBookingAction(payload);
    if (!res.ok) {
      play("error");
      if (res.code === "CONFLICT") {
        toast.error("That slot was just taken", { description: "Someone beat you to it — the calendar is refreshed." });
        onConflict?.();
      } else toast.error(res.error);
      return;
    }
    onBooked({
      id: res.data.id,
      title: res.data.title,
      startsAt: new Date(res.data.startsAt),
      endsAt: new Date(res.data.endsAt),
      status: res.data.status,
    });
  });

  if (blocked) {
    return (
      <div className="rounded-2xl border border-danger/40 bg-danger/10 p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-danger">
          <AlertTriangle className="size-4" /> Booking unavailable
        </p>
        <p className="mt-1 text-ink-2">{ctx.blockedReason}</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {admin ? (
        <div className="space-y-3 rounded-2xl border border-dashed border-coral/50 bg-coral/5 p-4">
          <p className="label-mono flex items-center gap-1.5 !text-coral">
            <ShieldCheck className="size-3.5" /> Admin · book on behalf of a member
          </p>
          <MemberPicker value={behalf} onChange={setBehalf} single placeholder="Search the member…" />
          <SwitchRow
            label="Override limits"
            description="Skip notice, advance window, duration and quota rules. Opening hours and overlaps still apply."
            checked={override}
            onCheckedChange={setOverride}
          />
        </div>
      ) : null}

      {/* Type */}
      <Controller
        control={control}
        name="type"
        render={({ field }) => (
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Booking type">
            {(
              [
                { value: "individual", label: "Just me / friends", icon: User },
                { value: "band", label: "For my band", icon: Guitar },
              ] as const
            ).map((o) => {
              const on = field.value === o.value;
              const disabled = o.value === "band" && noBands;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={disabled}
                  onClick={() => field.onChange(o.value)}
                  data-sound={o.value === "band" ? "strum" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-2xl border p-3 text-left text-sm font-medium transition-all active:scale-[0.97] disabled:opacity-40",
                    on ? "border-transparent bg-ink text-bg" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <span className={cn("flex size-8 items-center justify-center rounded-xl", on ? "bg-lime text-lime-ink" : "bg-surface-2")}>
                    <o.icon className="size-4" />
                  </span>
                  <span className="leading-tight">
                    {o.label}
                    {disabled ? <span className="block text-[11px] font-normal text-ink-3">Join a band first</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      />

      {v.type === "band" && !noBands ? (
        <Controller
          control={control}
          name="bandId"
          render={({ field }) => (
            <Field label="Band">
              <ChipGroup
                aria-label="Band"
                multiple={false}
                options={ctx.bands.map((b) => ({ value: b.id, label: b.name }))}
                value={field.value ? [field.value] : []}
                onChange={(x) => x[0] && field.onChange(x[0])}
              />
            </Field>
          )}
        />
      ) : null}

      <Field label="Session title" error={formState.errors.title?.message}>
        <Input {...register("title")} maxLength={80} />
      </Field>

      {dayOverrides.length > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-lime-text/30 bg-lime/10 px-3.5 py-2.5 text-xs text-ink-2">
          <CalendarPlus className="mt-0.5 size-4 shrink-0 text-lime-text" />
          <div>
            <p className="font-semibold text-ink">
              {dayOverrides.map((o) => o.title || "Special open day").join(" · ")}
            </p>
            <p className="text-ink-3">
              Whole-day booking hours active ({dayOverrides.map((o) => `${formatHm(o.startMinute)}–${formatHm(o.endMinute)}`).join(", ")} IST) — weekday class restrictions lifted.
            </p>
          </div>
        </div>
      ) : null}

      {/* When */}
      <div className={cn("grid gap-3", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-[1.3fr_1fr]")}>
        <Field label="Day">
          <Select {...register("date")}>
            {dates.map((d) => (
              <option key={d} value={d}>
                {dayLong(fromLocal(d, 0)).replace(/ \d{4}$/, "")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start">
          <Select {...register("startMinute", { valueAsNumber: true })}>
            {startOptions.map((o) => (
              <option key={o.m} value={o.m} disabled={!o.open && !(admin && override)}>
                {formatTime(fromLocal(v.date as LocalDate, o.m))}
                {o.open ? "" : " · closed"}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Controller
        control={control}
        name="duration"
        render={({ field }) => (
          <Field label="Length">
            <ChipGroup
              aria-label="Duration"
              multiple={false}
              options={durations.map((d) => ({ value: String(d), label: formatDuration(d) }))}
              value={[String(field.value)]}
              onChange={(x) => x[0] && field.onChange(Number(x[0]))}
            />
          </Field>
        )}
      />

      {/* Live summary */}
      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border p-4 transition-colors",
          problem ? "border-danger/50 bg-danger/10" : "border-lime-text/40 bg-lime/10",
        )}
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", problem ? "bg-danger text-white" : "bg-lime text-lime-ink")}>
            {problem ? <AlertTriangle className="size-5" /> : <CalendarClock className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-semibold leading-tight">
              {formatTime(startsAt)} – {formatTime(endsAt)}
              <span className="ml-2 text-sm font-normal text-ink-3">{formatDuration(Number(v.duration))}</span>
            </p>
            <p className="text-sm text-ink-2">{dayLong(startsAt)}</p>
            {endsNextDay ? (
              <Badge tone="sage" className="mt-1.5">
                <Moon className="size-3" /> Ends next day · {formatHm(toLocalParts(endsAt).minuteOfDay)}
              </Badge>
            ) : null}
            {problem ? <p className="mt-1.5 text-sm font-medium text-danger">{problem}</p> : null}
          </div>
        </div>
        {!admin ? (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-current/10 pt-3 text-xs text-ink-2">
            <span>
              Today’s quota: <b className="tabular-nums">{quota.dailyRemaining}</b>/{quota.dailyLimit} left
            </span>
            <span>
              This week: <b className="tabular-nums">{quota.weeklyRemaining}</b>/{quota.weeklyLimit} left
            </span>
            {r.requireApproval && !ctx.canManage ? <span className="text-amber">Needs admin approval</span> : null}
          </div>
        ) : null}
      </div>

      <Controller
        control={control}
        name="purpose"
        render={({ field }) => (
          <Field label="Purpose">
            <ChipGroup
              aria-label="Purpose"
              multiple={false}
              options={BOOKING_PURPOSES.map((p) => ({ value: p, label: p, icon: <Music2 className="size-3.5" /> }))}
              value={[field.value]}
              onChange={(x) => x[0] && field.onChange(x[0])}
            />
          </Field>
        )}
      />

      <Field
        label="Who’s playing"
        optional
        hint={
          v.type === "band" && participants.length === 0
            ? "Leave empty to add every current band member automatically."
            : `Approved Dhwani members only · up to ${r.maxParticipants} people`
        }
      >
        <MemberPicker value={participants} onChange={setParticipants} max={Math.max(0, r.maxParticipants - 1)} />
      </Field>

      {!compact ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Gear you need" optional>
            <Input {...register("requestedEquipment")} placeholder="Drum kit, 2 mics, keyboard stand…" maxLength={300} />
          </Field>
          <Field label="Notes" optional>
            <Textarea {...register("notes")} rows={1} className="min-h-11" placeholder="Setlist, recording, guests…" maxLength={500} />
          </Field>
        </div>
      ) : (
        <Field label="Notes" optional>
          <Input {...register("notes")} placeholder="Setlist, gear, guests…" maxLength={500} />
        </Field>
      )}

      <Button
        type="submit"
        size="xl"
        className="w-full"
        loading={formState.isSubmitting}
        disabled={Boolean(problem)}
        data-sound="strum"
      >
        {r.requireApproval && !ctx.canManage && !admin ? "Request this slot" : admin ? "Create booking" : "Book the room"}
      </Button>
    </form>
  );
}
