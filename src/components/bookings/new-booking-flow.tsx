"use client";
import { dayLong } from "@/components/calendar/types";
import * as React from "react";
import { useRouter } from "next/navigation";
import { motion } from "motion/react";
import { Moon, Sun, Sunrise, Sunset } from "lucide-react";
import { Badge, Card } from "@/components/ui/primitives";
import { DayStrip } from "@/components/calendar/day-strip";
import { selectionProblem } from "@/components/calendar/time-grid";
import { hydrate, type ScheduleData } from "@/components/calendar/types";
import { getScheduleAction } from "@/server/actions/bookings";
import { overridesForDate } from "@/lib/availability";
import { addDays, formatHm, formatTime, fromLocal, localDateOf, type LocalDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import { BookingForm, type BookingFormContext } from "./booking-form";
import { BookingSuccess, type BookedSummary } from "./booking-success";

const PERIODS = [
  { label: "Late night", from: 0, to: 360, icon: Moon },
  { label: "Morning", from: 360, to: 720, icon: Sunrise },
  { label: "Afternoon", from: 720, to: 1020, icon: Sun },
  { label: "Evening", from: 1020, to: 1440, icon: Sunset },
];

export function NewBookingFlow({
  ctx,
  initialSchedule,
  userName,
  prefill,
}: {
  ctx: BookingFormContext;
  initialSchedule: ScheduleData;
  userName: string;
  prefill: { date?: LocalDate; start?: Date; end?: Date; bandId?: string | null };
}) {
  const router = useRouter();
  const [schedule, setSchedule] = React.useState(() => hydrate(initialSchedule));
  const today = localDateOf(new Date());
  const [date, setDate] = React.useState<LocalDate>(prefill.start ? localDateOf(prefill.start) : (prefill.date ?? today));
  const [pick, setPick] = React.useState<{ start?: Date; end?: Date; key: number }>({ start: prefill.start, end: prefill.end, key: 0 });
  const [success, setSuccess] = React.useState<BookedSummary | null>(null);
  const r = ctx.rules;

  const refresh = React.useCallback(async () => {
    const res = await getScheduleAction({
      from: fromLocal(today, 0).toISOString(),
      to: fromLocal(addDays(ctx.latestDate, 2), 0).toISOString(),
    });
    if (res.ok) setSchedule(hydrate(res.data as unknown as ScheduleData));
  }, [today, ctx.latestDate]);

  const slots = React.useMemo(() => {
    const now = new Date();
    const out: Date[] = [];
    for (let m = 0; m < 1440; m += r.slotIncrementMinutes) {
      const start = fromLocal(date, m);
      const end = new Date(start.getTime() + r.defaultDurationMinutes * 60000);
      if (!selectionProblem({ start, end }, { windows: ctx.windows, overrides: ctx.overrides, rules: r, now, latestDate: ctx.latestDate, data: schedule })) out.push(start);
    }
    return out;
  }, [date, schedule, ctx.windows, ctx.overrides, ctx.latestDate, r]);

  const dayOverrides = React.useMemo(() => overridesForDate(date, ctx.overrides ?? []), [date, ctx.overrides]);

  const dots = React.useMemo(() => {
    const m = new Map<LocalDate, number>();
    for (const b of schedule.bookings) {
      if (b.status !== "pending" && b.status !== "confirmed") continue;
      const d = localDateOf(b.startsAt);
      m.set(d, (m.get(d) ?? 0) + 1);
    }
    return m;
  }, [schedule]);

  const pickedIso = pick.start?.toISOString();

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="min-w-0 space-y-4">
        <DayStrip start={today} days={r.maxAdvanceDays + 1} value={date} today={today} onChange={setDate} dots={dots} />
        <Card className="p-4">
          <p className="label-mono">{dayLong(fromLocal(date, 0))}</p>
          {dayOverrides.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {dayOverrides.map((o, idx) => (
                <Badge key={o.id ?? idx} tone="lime">
                  {o.title || "Special open day"} · {formatHm(o.startMinute)}–{formatHm(o.endMinute)} IST
                </Badge>
              ))}
            </div>
          ) : null}
          <p className="mt-1 text-sm text-ink-2">
            {slots.length > 0
              ? `${slots.length} free starting times for a ${r.defaultDurationMinutes}-minute session`
              : "No free time for a standard session on this day."}
          </p>
          <div className="mt-4 space-y-4">
            {PERIODS.map((p) => {
              const list = slots.filter((s) => {
                const m = Math.round((s.getTime() - fromLocal(date, 0).getTime()) / 60000);
                return m >= p.from && m < p.to;
              });
              if (list.length === 0) return null;
              return (
                <div key={p.label}>
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink-3">
                    <p.icon className="size-3.5" /> {p.label}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {list.map((s, i) => {
                      const on = pickedIso === s.toISOString();
                      return (
                        <motion.button
                          key={s.toISOString()}
                          type="button"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: Math.min(i, 16) * 0.015 }}
                          onClick={() =>
                            setPick((x) => ({
                              start: s,
                              end: new Date(s.getTime() + r.defaultDurationMinutes * 60000),
                              key: x.key + 1,
                            }))
                          }
                          className={cn(
                            "h-10 rounded-xl border text-sm font-semibold tabular-nums transition-all active:scale-95",
                            on
                              ? "border-transparent bg-lime text-lime-ink shadow-[0_8px_20px_-10px_var(--lime)]"
                              : "border-lime-text/30 bg-lime/5 text-ink hover:border-lime-text hover:bg-lime/15",
                          )}
                        >
                          {formatTime(s)}
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </section>
      <section className="min-w-0">
        <Card className="p-4 sm:p-6">
          <BookingForm
            key={pick.key}
            ctx={ctx}
            userName={userName}
            schedule={schedule}
            initial={{ start: pick.start, end: pick.end, bandId: prefill.bandId, date }}
            onDateChange={(d) => d !== date && setDate(d)}
            onBooked={(b) => {
              setSuccess(b);
              void refresh();
              router.refresh();
            }}
            onConflict={() => void refresh()}
          />
        </Card>
      </section>
      {success ? (
        <BookingSuccess
          booking={success}
          onAnother={() => {
            setSuccess(null);
            setPick((x) => ({ key: x.key + 1 }));
          }}
        />
      ) : null}
    </div>
  );
}
