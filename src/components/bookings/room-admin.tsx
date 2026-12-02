"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, CalendarOff, Copy, Lock, Plus, Printer, RotateCcw, Save, Sparkles, Sun, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, SwitchRow, Textarea } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { Badge, Card } from "@/components/ui/primitives";
import { HATCH } from "@/components/calendar/types";
import {
  cancelRoomBlockAction,
  createOpenOverrideAction,
  createRoomBlockAction,
  deleteOpenOverrideAction,
  openWholeDayTodayAction,
  rotateCheckInCodeAction,
  seedBitMesraCalendarAction,
  setWeeklyAvailabilityAction,
  updateRoomAction,
} from "@/server/actions/bookings";
import { WEEKDAY_NAMES } from "@/lib/availability";
import { OPEN_OVERRIDE_KINDS, type OpenOverrideKind } from "@/lib/validation/booking";
import { formatHm, formatRange, fromLocal, parseHm, todayLocal, type LocalDate } from "@/lib/time";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

type Win = { weekday: number; startMinute: number; endMinute: number };
type Row = { key: number; start: string; end: string };
type Block = { id: string; startsAt: Date; endsAt: Date; reason: string; cancelledAt: Date | null; createdByName: string };
type OpenOverride = {
  id: string;
  startDate: LocalDate;
  endDate: LocalDate;
  kind: string;
  title: string;
  startMinute: number;
  endMinute: number;
  isActive: boolean;
  createdByName: string | null;
};

const ORDER = [1, 2, 3, 4, 5, 6, 0];
let seq = 0;

function useExec() {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const exec = async <T,>(key: string, fn: () => Promise<{ ok: true; data: T; message?: string } | { ok: false; error: string }>) => {
    setBusy(key);
    const res = await fn();
    setBusy(null);
    if (!res.ok) {
      play("error");
      toast.error(res.error);
      return null;
    }
    play("success");
    if (res.message) toast.success(res.message);
    router.refresh();
    return res.data;
  };
  return { busy, exec };
}

/* ───────────────────────────── weekly schedule ───────────────────────────── */

function ScheduleEditor({ roomId, windows }: { roomId: string; windows: Win[] }) {
  const { busy, exec } = useExec();
  const initial = React.useMemo(() => {
    const m = new Map<number, Row[]>();
    for (const d of ORDER) m.set(d, []);
    for (const w of windows) m.get(w.weekday)!.push({ key: seq++, start: formatHm(w.startMinute), end: formatHm(w.endMinute) });
    return m;
  }, [windows]);
  const [rows, setRows] = React.useState(initial);
  const [dirty, setDirty] = React.useState(false);

  const update = (day: number, fn: (list: Row[]) => Row[]) => {
    setRows((m) => new Map(m).set(day, fn(m.get(day) ?? [])));
    setDirty(true);
  };
  const parsed = (r: Row) => {
    try {
      const s = parseHm(r.start);
      const e = parseHm(r.end);
      return s < e ? { s, e } : null;
    } catch {
      return null;
    }
  };
  const allValid = [...rows.values()].every((l) => l.every((r) => parsed(r)));

  const save = async () => {
    const out: Win[] = [];
    for (const [weekday, list] of rows) for (const r of list) {
      const p = parsed(r);
      if (p) out.push({ weekday, startMinute: p.s, endMinute: p.e });
    }
    const res = await exec("save", () => setWeeklyAvailabilityAction(roomId, out));
    if (res) {
      setDirty(false);
      if (res.bookingsOutsideNewHours.length > 0) {
        toast.warning(`${res.bookingsOutsideNewHours.length} upcoming booking(s) now fall outside opening hours`, {
          description: "They were kept. Review them in Admin → Bookings.",
        });
      }
    }
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-mono">weekly opening hours · IST</p>
          <h2 className="text-xl font-semibold">When members can book</h2>
          <p className="mt-1 text-sm text-ink-3">Use 24:00 for midnight. Windows that touch midnight join up, so late-night sessions can run into the next morning.</p>
        </div>
        <Button onClick={save} loading={busy === "save"} disabled={!dirty || !allValid}>
          <Save /> Save schedule
        </Button>
      </div>

      {/* Preview */}
      <div className="mb-5 space-y-1.5" aria-hidden>
        {ORDER.map((d) => (
          <div key={d} className="flex items-center gap-2">
            <span className="w-9 text-[11px] font-medium text-ink-3">{WEEKDAY_NAMES[d]!.slice(0, 3)}</span>
            <div className="relative h-4 flex-1 overflow-hidden rounded-md border border-line" style={{ backgroundImage: HATCH }}>
              {(rows.get(d) ?? []).map((r) => {
                const p = parsed(r);
                if (!p) return null;
                return (
                  <span
                    key={r.key}
                    className="absolute inset-y-0 rounded-sm bg-lime transition-all duration-300"
                    style={{ left: `${(p.s / 1440) * 100}%`, width: `${((p.e - p.s) / 1440) * 100}%` }}
                  />
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex justify-between pl-11 text-[10px] text-ink-3">
          {["00", "06", "12", "18", "24"].map((h) => (
            <span key={h}>{h}:00</span>
          ))}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {ORDER.map((d) => {
          const list = rows.get(d) ?? [];
          return (
            <div key={d} className="rounded-2xl bg-surface-2 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-semibold">{WEEKDAY_NAMES[d]}</p>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => update(d, () => [{ key: seq++, start: "00:00", end: "24:00" }])}
                  >
                    All day
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Add window on ${WEEKDAY_NAMES[d]}`} onClick={() => update(d, (l) => [...l, { key: seq++, start: "17:30", end: "24:00" }])}>
                    <Plus />
                  </Button>
                </div>
              </div>
              {list.length === 0 ? <p className="text-xs text-ink-3">Closed all day</p> : null}
              <ul className="space-y-1.5">
                {list.map((r) => {
                  const bad = !parsed(r);
                  return (
                    <li key={r.key} className="flex items-center gap-1.5">
                      <Input
                        value={r.start}
                        onChange={(e) => update(d, (l) => l.map((x) => (x.key === r.key ? { ...x, start: e.target.value } : x)))}
                        className={cn("h-9 font-mono text-sm", bad && "border-danger")}
                        aria-label="Opens"
                        inputMode="numeric"
                        placeholder="HH:MM"
                      />
                      <span className="text-ink-3">–</span>
                      <Input
                        value={r.end}
                        onChange={(e) => update(d, (l) => l.map((x) => (x.key === r.key ? { ...x, end: e.target.value } : x)))}
                        className={cn("h-9 font-mono text-sm", bad && "border-danger")}
                        aria-label="Closes"
                        inputMode="numeric"
                        placeholder="HH:MM"
                      />
                      <Button variant="ghost" size="icon-sm" aria-label="Remove window" onClick={() => update(d, (l) => l.filter((x) => x.key !== r.key))}>
                        <X />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ───────────────────────────── room info ───────────────────────────── */

function RoomInfo({ room }: { room: { id: string; name: string; description: string | null; location: string | null; capacity: number; isActive: boolean } }) {
  const { busy, exec } = useExec();
  const [v, setV] = React.useState({ ...room, description: room.description ?? "", location: room.location ?? "" });
  return (
    <Card className="space-y-4 p-5">
      <div>
        <p className="label-mono">room</p>
        <h2 className="text-xl font-semibold">Details</h2>
      </div>
      <Field label="Name">
        <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <Field label="Location">
          <Input value={v.location} onChange={(e) => setV({ ...v, location: e.target.value })} />
        </Field>
        <Field label="Capacity">
          <Input type="number" min={1} max={200} value={v.capacity} onChange={(e) => setV({ ...v, capacity: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Description">
        <Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} rows={2} />
      </Field>
      <SwitchRow
        label="Open for bookings"
        description="Turn off to take the room off the calendar entirely."
        checked={v.isActive}
        onCheckedChange={(x) => setV({ ...v, isActive: x })}
      />
      <Button
        loading={busy === "room"}
        onClick={() =>
          void exec("room", () =>
            updateRoomAction(room.id, {
              name: v.name,
              location: v.location || null,
              description: v.description || null,
              capacity: v.capacity,
              isActive: v.isActive,
            }),
          )
        }
      >
        <Save /> Save details
      </Button>
    </Card>
  );
}

/* ───────────────────────────── check-in code ───────────────────────────── */

function CheckInCode({ roomId, roomName, code, url, qrSvg }: { roomId: string; roomName: string; code: string; url: string; qrSvg: string }) {
  const { exec } = useExec();
  const print = () => {
    const w = window.open("", "_blank", "width=720,height=900");
    if (!w) return;
    w.document.write(`<!doctype html><title>Check-in QR · ${roomName}</title>
<style>body{font-family:system-ui,sans-serif;text-align:center;padding:48px;color:#0b0b0a}
h1{font-size:44px;margin:0 0 6px}p{font-size:20px;margin:0 0 28px;color:#444}
.qr{width:420px;margin:0 auto}.code{font-family:monospace;font-size:22px;letter-spacing:3px;margin-top:24px}</style>
<h1>Check in to ${roomName.replace(/</g, "")}</h1><p>Scan with your phone camera when your session starts.</p>
<div class="qr">${qrSvg}</div><div class="code">${code}</div><p style="margin-top:28px;font-size:14px">Dhwani OS · only checked-in sessions count</p>
<script>onload=()=>{print()}</script>`);
    w.document.close();
  };
  return (
    <Card className="p-5">
      <p className="label-mono">attendance</p>
      <h2 className="text-xl font-semibold">Room check-in QR</h2>
      <p className="mt-1 text-sm text-ink-3">Print and stick this inside the room. Members scan it during their session to confirm attendance.</p>
      <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="size-44 shrink-0 rounded-2xl bg-white p-2.5 shadow-lg [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        <div className="w-full min-w-0 space-y-2">
          <p className="label-mono">code</p>
          <p className="break-all rounded-xl bg-surface-2 px-3 py-2 font-mono text-sm tracking-wider">{code}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={print}>
              <Printer /> Print poster
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                toast.success("Check-in link copied");
              }}
            >
              <Copy /> Copy link
            </Button>
            <ConfirmDialog
              trigger={
                <Button variant="danger" size="sm">
                  <RotateCcw /> Rotate code
                </Button>
              }
              title="Issue a new code?"
              description="The current QR stops working immediately. Print and replace the poster in the room."
              confirmLabel="Rotate"
              tone="danger"
              onConfirm={async () => Boolean(await exec("rotate", () => rotateCheckInCodeAction(roomId)))}
            />
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ───────────────────────────── maintenance blocks ───────────────────────────── */

function Blocks({ roomId, blocks }: { roomId: string; blocks: Block[] }) {
  const { busy, exec } = useExec();
  const today = todayLocal();
  const [f, setF] = React.useState({ date: today, start: "09:00", endDate: today, end: "17:00", reason: "", cancelConflicts: false });
  const create = async () => {
    let s: number, e: number;
    try {
      s = parseHm(f.start);
      e = parseHm(f.end);
    } catch {
      toast.error("Use HH:MM times");
      return;
    }
    const res = await exec("block", () =>
      createRoomBlockAction({
        roomId,
        startsAt: fromLocal(f.date, s).toISOString(),
        endsAt: fromLocal(f.endDate, e).toISOString(),
        reason: f.reason,
        cancelConflicts: f.cancelConflicts,
      }),
    );
    if (res) {
      toast.success(res.cancelledBookings > 0 ? `Room blocked · ${res.cancelledBookings} booking(s) cancelled and notified` : "Room blocked");
      setF({ ...f, reason: "" });
    }
  };
  const now = new Date();
  return (
    <Card className="p-5">
      <p className="label-mono">maintenance</p>
      <h2 className="text-xl font-semibold">Block the room</h2>
      <p className="mt-1 text-sm text-ink-3">Repairs, deep cleaning, club meetings — blocked time can’t be booked.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="From">
          <div className="flex gap-2">
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} />
            <Input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} className="w-32" aria-label="Start time" />
          </div>
        </Field>
        <Field label="Until">
          <div className="flex gap-2">
            <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
            <Input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} className="w-32" aria-label="End time" />
          </div>
        </Field>
      </div>
      <Field label="Reason" className="mt-3">
        <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Drum kit re-skinning" maxLength={200} />
      </Field>
      <SwitchRow
        label="Cancel overlapping bookings"
        description="Otherwise the block is refused if anyone has booked that time."
        checked={f.cancelConflicts}
        onCheckedChange={(x) => setF({ ...f, cancelConflicts: x })}
      />
      <Button onClick={create} loading={busy === "block"} disabled={f.reason.trim().length < 2} variant="coral">
        <Lock /> Block time
      </Button>

      <div className="mt-6">
        <p className="label-mono mb-2">upcoming & recent blocks</p>
        {blocks.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <CalendarOff className="size-4" /> No blocks scheduled.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {blocks.map((b) => {
              const past = b.endsAt <= now;
              return (
                <li key={b.id} className={cn("flex items-center gap-3 py-2.5", (b.cancelledAt || past) && "opacity-55")}>
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-coral/15 text-coral">
                    <Lock className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{b.reason}</p>
                    <p className="text-xs text-ink-3">
                      {formatRange(b.startsAt, b.endsAt)} · by {b.createdByName}
                    </p>
                  </div>
                  {b.cancelledAt ? (
                    <Badge>Removed</Badge>
                  ) : past ? (
                    <Badge>Ended</Badge>
                  ) : (
                    <ConfirmDialog
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label="Remove block">
                          <Trash2 />
                        </Button>
                      }
                      title="Remove this block?"
                      description="The time opens up for bookings again."
                      confirmLabel="Remove"
                      onConfirm={async () => Boolean(await exec("cancel", () => cancelRoomBlockAction(b.id)))}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = {
  holiday: "Holiday",
  vacation: "Vacation",
  event: "Campus event",
  special: "Special open day",
};

function OpenOverridesEditor({ roomId, overrides }: { roomId: string; overrides: OpenOverride[] }) {
  const { busy, exec } = useExec();
  const today = todayLocal();
  const [todayLabel, setTodayLabel] = React.useState("");
  const [form, setForm] = React.useState({
    startDate: today,
    endDate: today,
    kind: "holiday" as OpenOverrideKind,
    title: "",
    wholeDay: true,
    start: "08:00",
    end: "17:30",
  });

  const openToday = async () => {
    const res = await exec("today", () => openWholeDayTodayAction(roomId, todayLabel.trim() || undefined, "holiday"));
    if (res) setTodayLabel("");
  };

  const seedCalendar = async () => {
    const res = await exec("seed", () => seedBitMesraCalendarAction(roomId));
    if (res) {
      toast.success(
        res.inserted > 0
          ? `Added ${res.inserted} BIT Mesra 2026–2027 holiday & vacation entries`
          : "All BIT Mesra 2026–2027 entries are already present",
      );
    }
  };

  const addCustom = async () => {
    let startMinute = 0;
    let endMinute = 1440;
    if (!form.wholeDay) {
      try {
        startMinute = parseHm(form.start);
        endMinute = parseHm(form.end);
      } catch {
        toast.error("Use valid HH:MM times (or 24:00 for midnight)");
        return;
      }
      if (endMinute <= startMinute) {
        toast.error("End time must be after start time");
        return;
      }
    }
    const res = await exec("override", () =>
      createOpenOverrideAction({
        roomId,
        startDate: form.startDate,
        endDate: form.endDate,
        kind: form.kind,
        title: form.title,
        startMinute,
        endMinute,
      }),
    );
    if (res) setForm((f) => ({ ...f, title: "" }));
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono">Holidays, vacations & special hours</p>
          <h2 className="text-xl font-semibold">Whole-day & event overrides</h2>
          <p className="mt-1 text-sm text-ink-3">
            Lift weekday class-hour limits for holidays, fests, or semester breaks so members can book across the whole day (00:00–24:00 IST).
          </p>
        </div>
        <Button variant="secondary" onClick={seedCalendar} loading={busy === "seed"}>
          <CalendarDays className="size-4" /> Seed BIT Mesra 2026–27 calendar
        </Button>
      </div>

      {/* One-click open whole day today */}
      <div className="mb-5 flex flex-col gap-2 rounded-2xl border border-lime-text/30 bg-lime/10 p-3.5 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">Open the room all day today ({today})</p>
          <p className="text-xs text-ink-3">Instantly opens 00:00–24:00 IST today without editing weekly recurring hours.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={todayLabel}
            onChange={(e) => setTodayLabel(e.target.value)}
            placeholder="Reason (optional, e.g. Tech Fest)"
            maxLength={100}
            className="h-9 w-56 bg-surface"
          />
          <Button onClick={openToday} loading={busy === "today"} size="sm">
            <Sun className="size-4" /> Open whole day today
          </Button>
        </div>
      </div>

      {/* Add date or date-range override */}
      <div className="rounded-2xl border border-line bg-surface-2/60 p-4">
        <p className="mb-3 text-sm font-semibold">Add a holiday, vacation or event range</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="From date">
            <Input
              type="date"
              value={form.startDate}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  startDate: e.target.value,
                  endDate: e.target.value > f.endDate ? e.target.value : f.endDate,
                }))
              }
            />
          </Field>
          <Field label="To date">
            <Input
              type="date"
              value={form.endDate}
              onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
            />
          </Field>
          <Field label="Category">
            <Select value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as OpenOverrideKind }))}>
              {OPEN_OVERRIDE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k] ?? k}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Label">
            <Input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Winter Break, BITOTSAV"
              maxLength={100}
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <SwitchRow
              label="Whole day (00:00 – 24:00)"
              description="Opens all 24 hours; toggle off for custom extra hours."
              checked={form.wholeDay}
              onCheckedChange={(checked) => setForm((f) => ({ ...f, wholeDay: checked }))}
            />
            {!form.wholeDay ? (
              <div className="flex items-center gap-2">
                <Input
                  value={form.start}
                  onChange={(e) => setForm((f) => ({ ...f, start: e.target.value }))}
                  className="h-9 w-24 font-mono text-sm"
                  aria-label="Extra hours start"
                />
                <span className="text-xs text-ink-3">to</span>
                <Input
                  value={form.end}
                  onChange={(e) => setForm((f) => ({ ...f, end: e.target.value }))}
                  className="h-9 w-24 font-mono text-sm"
                  aria-label="Extra hours end"
                />
              </div>
            ) : null}
          </div>
          <Button onClick={addCustom} loading={busy === "override"} disabled={form.title.trim().length < 2}>
            <Plus className="size-4" /> Add open override
          </Button>
        </div>
      </div>

      {/* Scheduled overrides list */}
      <div className="mt-5">
        <p className="label-mono mb-2">Active & upcoming holidays and vacations ({overrides.length})</p>
        {overrides.length === 0 ? (
          <p className="text-sm text-ink-3">
            No upcoming holiday or vacation overrides yet. Click “Seed BIT Mesra 2026–27 calendar” above to load all academic breaks and holidays.
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-line overflow-y-auto pr-1">
            {overrides.map((o) => {
              const allDay = o.startMinute === 0 && o.endMinute === 1440;
              const sameDay = o.startDate === o.endDate;
              const isActiveToday = o.startDate <= today && today <= o.endDate;
              return (
                <li key={o.id} className="flex items-center gap-3 py-2.5">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-xl",
                      isActiveToday ? "bg-lime text-lime-ink" : "bg-surface-2 text-ink-2",
                    )}
                  >
                    {o.kind === "vacation" ? <Sparkles className="size-4" /> : <CalendarDays className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold">{o.title}</p>
                      <Badge tone={o.kind === "vacation" ? "lime" : o.kind === "event" ? "coral" : "neutral"}>
                        {KIND_LABEL[o.kind] ?? o.kind}
                      </Badge>
                      {isActiveToday ? <Badge tone="lime">Active today</Badge> : null}
                    </div>
                    <p className="text-xs text-ink-3">
                      {sameDay ? o.startDate : `${o.startDate} → ${o.endDate}`} ·{" "}
                      {allDay ? "All day (00:00–24:00 IST)" : `${formatHm(o.startMinute)}–${formatHm(o.endMinute)} IST`}
                      {o.createdByName ? ` · added by ${o.createdByName}` : ""}
                    </p>
                  </div>
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${o.title}`}>
                        <Trash2 />
                      </Button>
                    }
                    title="Remove this open-day override?"
                    description={`“${o.title}” will revert to the normal weekly room schedule. Existing bookings aren’t deleted automatically.`}
                    confirmLabel="Remove"
                    onConfirm={async () => Boolean(await exec("del-override", () => deleteOpenOverrideAction(o.id)))}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

export function RoomAdmin(props: {
  room: { id: string; name: string; description: string | null; location: string | null; capacity: number; isActive: boolean };
  windows: Win[];
  overrides: OpenOverride[];
  code: string;
  checkInUrl: string;
  qrSvg: string;
  blocks: Block[];
}) {
  return (
    <div className="space-y-5">
      <ScheduleEditor roomId={props.room.id} windows={props.windows} />
      <OpenOverridesEditor roomId={props.room.id} overrides={props.overrides} />
      <div className="grid gap-5 lg:grid-cols-2">
        <CheckInCode roomId={props.room.id} roomName={props.room.name} code={props.code} url={props.checkInUrl} qrSvg={props.qrSvg} />
        <RoomInfo room={props.room} />
      </div>
      <Blocks roomId={props.room.id} blocks={props.blocks} />
    </div>
  );
}
