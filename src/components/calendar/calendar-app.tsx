"use client";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Plus, RefreshCw, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Equalizer } from "@/components/music/art";
import { BookingForm, type BookingFormContext } from "@/components/bookings/booking-form";
import { BookingSuccess, type BookedSummary } from "@/components/bookings/booking-success";
import { getNextAvailableAction, getScheduleAction } from "@/server/actions/bookings";
import {
  addDays,
  formatDay,
  formatMonth,
  formatTime,
  fromLocal,
  localDateOf,
  type LocalDate,
} from "@/lib/time";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { AgendaView } from "./agenda-view";
import { DayStrip } from "./day-strip";
import { CalendarLegend } from "./legend";
import { MonthView } from "./month-view";
import { TimeGrid } from "./time-grid";
import { CAL_VIEWS, hydrate, rangeFor, rangeInstants, stepDate, type CalView, type ScheduleData, type Selection } from "./types";

const VIEW_LABEL: Record<CalView, string> = { day: "Day", week: "Week", month: "Month", agenda: "List" };

export function CalendarApp({
  initialView,
  explicitView,
  initialDate,
  initialData,
  ctx,
  userName,
  serverNow,
}: {
  /** Render-time clock from the server, so the first client render hydrates identically. */
  serverNow: string;
  initialView: CalView;
  explicitView: boolean;
  initialDate: LocalDate;
  initialData: ScheduleData;
  ctx: BookingFormContext;
  userName: string;
}) {
  const router = useRouter();
  const [view, setView] = React.useState<CalView>(initialView);
  const [date, setDate] = React.useState<LocalDate>(initialDate);
  const [data, setData] = React.useState<ScheduleData>(() => hydrate(initialData));
  const [loading, setLoading] = React.useState(false);
  const [now, setNow] = React.useState(() => new Date(serverNow));
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [success, setSuccess] = React.useState<BookedSummary | null>(null);
  const [nextFree, setNextFree] = React.useState<Array<{ start: Date; end: Date }>>([]);
  const [dir, setDir] = React.useState(0);
  const cache = React.useRef<Map<string, ScheduleData> | null>(null);
  if (cache.current === null) {
    cache.current = new Map([[`${initialView}:${rangeFor(initialView, initialDate).from}`, hydrate(initialData)]]);
  }
  const today = localDateOf(now);

  // Phones default to the day view unless the URL asked for something else.
  React.useEffect(() => {
    if (!explicitView && window.matchMedia("(max-width: 767px)").matches && initialView === "week") setView("day");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tick the now-line.
  React.useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const load = React.useCallback(
    async (v: CalView, d: LocalDate, force = false) => {
      const key = `${v}:${rangeFor(v, d).from}`;
      const cached = cache.current!.get(key);
      // Stale-while-revalidate: paint the cached range instantly, then refresh it.
      if (cached && !force) setData(cached);
      setLoading(true);
      const r = rangeInstants(v, d);
      const res = await getScheduleAction({ from: r.from.toISOString(), to: r.to.toISOString() });
      setLoading(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const fresh = hydrate(res.data as unknown as ScheduleData);
      cache.current!.set(key, fresh);
      setData((cur) => (key === `${v}:${rangeFor(v, d).from}` ? fresh : cur));
    },
    [],
  );

  React.useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", view);
    url.searchParams.set("date", date);
    window.history.replaceState(null, "", url.toString());
    void load(view, date);
  }, [view, date, load]);

  React.useEffect(() => {
    getNextAvailableAction(ctx.rules.defaultDurationMinutes).then((res) => {
      if (res.ok) setNextFree(res.data.map((x) => ({ start: new Date(x.start), end: new Date(x.end) })));
    });
  }, [ctx.rules.defaultDurationMinutes, data]);

  const go = (d: 1 | -1) => {
    setDir(d);
    setDate((x) => stepDate(view, x, d));
  };
  const refresh = async () => {
    cache.current!.clear();
    await load(view, date, true);
    router.refresh();
  };

  // Horizontal swipe (touch) on day/week views.
  const swipe = React.useRef<{ x: number; y: number; t: number } | null>(null);
  const onSwipeStart = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    swipe.current = { x: e.clientX, y: e.clientY, t: Date.now() };
  };
  const onSwipeEnd = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - s.t < 700) {
      play("nav");
      go(dx < 0 ? 1 : -1);
    }
  };

  const range = rangeFor(view, date);
  const dates = Array.from({ length: view === "day" ? 1 : 7 }, (_, i) => addDays(range.from, i));
  const title =
    view === "month"
      ? formatMonth(fromLocal(date, 0))
      : view === "day"
        ? formatDay(fromLocal(date, 0))
        : `${formatDay(fromLocal(range.from, 0))} – ${formatDay(fromLocal(addDays(range.from, range.days - 1), 0))}`;

  const dots = React.useMemo(() => {
    const m = new Map<LocalDate, number>();
    for (const b of data.bookings) {
      if (b.status === "cancelled" || b.status === "declined") continue;
      const d = localDateOf(b.startsAt);
      m.set(d, (m.get(d) ?? 0) + 1);
    }
    return m;
  }, [data]);

  const openSheet = (sel: Selection) => setSelection(sel);

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => go(-1)} aria-label="Previous">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => go(1)} aria-label="Next">
            <ChevronRight />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDir(0);
              setDate(today);
            }}
          >
            Today
          </Button>
        </div>
        <h2 className="min-w-0 flex-1 truncate font-display text-xl font-semibold sm:text-2xl">
          {title}
          {loading ? <Equalizer bars={3} className="ml-2 h-3 text-lime-text" /> : null}
        </h2>
        <Button variant="ghost" size="icon-sm" onClick={refresh} aria-label="Refresh" className="hidden sm:inline-flex">
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
        <Segmented
          aria-label="Calendar view"
          className="order-last w-full justify-between sm:order-none sm:w-auto"
          options={CAL_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v] }))}
          value={view}
          onChange={(v) => {
            setDir(0);
            setView(v);
          }}
        />
        <Button
          className="hidden sm:inline-flex"
          data-sound="strum"
          onClick={() => {
            const n = nextFree[0];
            if (n) openSheet(n);
            else router.push("/bookings/new");
          }}
          disabled={!ctx.canBook}
        >
          <Plus /> Book
        </Button>
      </div>

      {!ctx.canBook && ctx.blockedReason ? (
        <p className="rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{ctx.blockedReason}</p>
      ) : null}

      {view === "day" ? (
        <DayStrip
          start={addDays(today, -2)}
          days={ctx.rules.maxAdvanceDays + 3}
          value={date}
          today={today}
          onChange={(d) => {
            setDir(d > date ? 1 : -1);
            setDate(d);
          }}
          dots={dots}
          disabledAfter={undefined}
        />
      ) : null}

      <div onPointerDown={onSwipeStart} onPointerUp={onSwipeEnd} onPointerCancel={() => (swipe.current = null)}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${view}:${range.from}`}
            initial={{ opacity: 0, x: dir * 36 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -36 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {view === "day" || view === "week" ? (
              <TimeGrid
                className="h-[calc(100dvh-17rem)] min-h-[26rem] md:h-[calc(100dvh-13rem)]"
                dates={dates}
                data={data}
                windows={ctx.windows}
                overrides={ctx.overrides}
                rules={ctx.rules}
                now={now}
                latestDate={ctx.latestDate}
                canBook={ctx.canBook}
                onSelect={openSheet}
                hourPx={view === "day" ? 60 : 52}
              />
            ) : view === "month" ? (
              <MonthView
                from={range.from}
                anchor={date}
                data={data}
                windows={ctx.windows}
                overrides={ctx.overrides}
                today={today}
                onPick={(d) => {
                  play("nav");
                  setDate(d);
                  setView("day");
                }}
              />
            ) : (
              <AgendaView data={data} from={date} now={now} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Next free slots */}
      {ctx.canBook && nextFree.length > 0 ? (
        <section aria-label="Next free slots">
          <p className="label-mono mb-2 flex items-center gap-1.5">
            <Sparkles className="size-3 text-lime-text" /> next free slots
          </p>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0">
            {nextFree.map((s) => (
              <button
                key={s.start.toISOString()}
                type="button"
                onClick={() => openSheet(s)}
                data-sound="open"
                className="group shrink-0 rounded-2xl border border-lime-text/40 bg-lime/10 px-3.5 py-2 text-left transition-all hover:-translate-y-0.5 hover:bg-lime/20 active:scale-95"
              >
                <span className="block text-[11px] font-medium text-ink-3">
                  {localDateOf(s.start) === today ? "Today" : formatDay(s.start)}
                </span>
                <span className="font-display text-sm font-semibold">
                  {formatTime(s.start)} – {formatTime(s.end)}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <CalendarLegend />
      <p className="text-xs text-ink-3">
        <span className="hidden md:inline">Drag across free time to pick a slot, or click once for a {ctx.rules.defaultDurationMinutes}-minute session. </span>
        <span className="md:hidden">Tap free time to book · swipe to change day. </span>
        All times are IST.
      </p>

      {/* Mobile floating book button */}
      {ctx.canBook ? (
        <button
          type="button"
          onClick={() => (nextFree[0] ? openSheet(nextFree[0]) : router.push("/bookings/new"))}
          data-sound="strum"
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-12 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-bg shadow-2xl active:scale-95 sm:hidden"
        >
          <Plus className="size-4" /> Quick book
        </button>
      ) : null}

      <Modal
        open={selection !== null}
        onOpenChange={(o) => !o && setSelection(null)}
        title="Book the room"
        description={ctx.roomName ?? undefined}
        size="lg"
      >
        {selection ? (
          <div className="pb-4">
            <BookingForm
              ctx={ctx}
              userName={userName}
              initial={{ start: selection.start, end: selection.end }}
              schedule={data}
              compact
              onBooked={(b) => {
                setSelection(null);
                setSuccess(b);
                void refresh();
              }}
              onConflict={() => void refresh()}
            />
          </div>
        ) : null}
      </Modal>

      {success ? <BookingSuccess booking={success} onAnother={() => setSuccess(null)} /> : null}
    </div>
  );
}
