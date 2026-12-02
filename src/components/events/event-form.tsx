"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, SwitchRow, Textarea } from "@/components/ui/form";
import { createEventAction, updateEventAction } from "@/server/actions/events";
import { formatHm, fromLocal, localDateOf, parseHm, toLocalParts } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "./use-action";
import { ACCENT_SWATCHES, EVENT_TYPES, EVENT_TYPE_LABELS, type EventTypeKey } from "./labels";

export type EventFormValues = {
  id?: string;
  title: string;
  type: EventTypeKey;
  description: string;
  venue: string;
  startsAt: string; // ISO
  endsAt: string; // ISO
  capacity: number | null;
  registrationOpen: boolean;
  accentColor: string;
};

const splitIso = (iso: string) => {
  const d = new Date(iso);
  return { date: localDateOf(d), time: formatHm(toLocalParts(d).minuteOfDay) };
};

/** Create / edit an event. Dates and times are entered in IST and sent as ISO instants. */
export function EventForm({ initial, onDone }: { initial?: EventFormValues; onDone?: (id?: string) => void }) {
  const router = useRouter();
  const { exec, pending } = useAction();
  const defaultStart = React.useMemo(() => {
    const d = new Date(Date.now() + 7 * 86_400_000);
    return fromLocal(localDateOf(d), 18 * 60).toISOString();
  }, []);
  const s0 = splitIso(initial?.startsAt ?? defaultStart);
  const e0 = splitIso(initial?.endsAt ?? new Date(new Date(defaultStart).getTime() + 3 * 3600_000).toISOString());
  const [v, setV] = React.useState({
    title: initial?.title ?? "",
    type: initial?.type ?? ("jam" as EventTypeKey),
    description: initial?.description ?? "",
    venue: initial?.venue ?? "",
    startDate: s0.date,
    startTime: s0.time,
    endDate: e0.date,
    endTime: e0.time,
    capacity: initial?.capacity ? String(initial.capacity) : "",
    registrationOpen: initial?.registrationOpen ?? true,
    accentColor: initial?.accentColor ?? ACCENT_SWATCHES[0]!,
  });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  const submit = async () => {
    let startsAt: string, endsAt: string;
    try {
      startsAt = fromLocal(v.startDate, parseHm(v.startTime)).toISOString();
      endsAt = fromLocal(v.endDate, parseHm(v.endTime)).toISOString();
    } catch {
      setErrors({ startsAt: "Enter valid dates and times" });
      return;
    }
    if (endsAt <= startsAt) {
      setErrors({ endsAt: "The event must end after it starts" });
      return;
    }
    setErrors({});
    const payload = {
      title: v.title,
      type: v.type,
      description: v.description,
      venue: v.venue,
      startsAt,
      endsAt,
      capacity: v.capacity ? Number(v.capacity) : null,
      registrationOpen: v.registrationOpen,
      accentColor: v.accentColor,
    };
    if (initial?.id) {
      const r = await exec("save", () => updateEventAction({ eventId: initial.id, ...payload }));
      if (r.ok) onDone?.(initial.id);
    } else {
      const r = await exec("save", () => createEventAction(payload), { sound: "strum" });
      if (r.ok) {
        onDone?.(r.data.id);
        router.push(`/admin/events/${r.data.id}`);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div
        className="rounded-2xl p-4 text-white transition-colors"
        style={{ background: `linear-gradient(135deg, ${v.accentColor}, color-mix(in oklab, ${v.accentColor} 30%, #0b0b0a))` }}
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-white/80">{EVENT_TYPE_LABELS[v.type]}</p>
        <p className="mt-1 font-display text-2xl font-bold uppercase leading-none tracking-tight">{v.title || "Your event"}</p>
      </div>
      <Field label="Title">
        <Input value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={120} placeholder="Live Jam 2026" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select value={v.type} onChange={(e) => set("type", e.target.value as EventTypeKey)}>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Venue">
          <Input value={v.venue} onChange={(e) => set("venue", e.target.value)} maxLength={160} placeholder="IC Arena" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Starts (IST)" error={errors.startsAt}>
          <Input type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
        <Field label="Time">
          <Input type="time" value={v.startTime} onChange={(e) => set("startTime", e.target.value)} step={300} />
        </Field>
        <Field label="Ends (IST)" error={errors.endsAt}>
          <Input type="date" value={v.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </Field>
        <Field label="Time">
          <Input type="time" value={v.endTime} onChange={(e) => set("endTime", e.target.value)} step={300} />
        </Field>
      </div>
      <Field label="Description">
        <Textarea value={v.description} onChange={(e) => set("description", e.target.value)} className="min-h-32" maxLength={5000} />
      </Field>
      <Field label="Capacity" optional hint="Leave empty for open entry.">
        <Input type="number" inputMode="numeric" min={1} value={v.capacity} onChange={(e) => set("capacity", e.target.value)} />
      </Field>
      <Field label="Poster colour">
        <div className="flex flex-wrap gap-2">
          {ACCENT_SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Colour ${c}`}
              aria-pressed={v.accentColor === c}
              onClick={() => set("accentColor", c)}
              className={cn(
                "flex size-9 items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition-transform active:scale-90",
                v.accentColor === c && "ring-2 ring-ink",
              )}
              style={{ background: c }}
            >
              {v.accentColor === c ? <Check className="size-4 text-black/70" /> : null}
            </button>
          ))}
        </div>
      </Field>
      <SwitchRow label="Registration open" description="Members can RSVP." checked={v.registrationOpen} onCheckedChange={(x) => set("registrationOpen", x)} />
      <Button className="w-full" size="lg" onClick={submit} loading={pending === "save"} data-sound="off">
        {initial?.id ? "Save changes" : "Create draft"}
      </Button>
    </div>
  );
}
