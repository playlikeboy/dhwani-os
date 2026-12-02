"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, SwitchRow } from "@/components/ui/form";
import { Card, CardHeader } from "@/components/ui/primitives";
import type { Settings, SettingsSection } from "@/lib/settings-schema";
import { updateSettingsAction } from "@/server/actions/settings";
import { play } from "@/lib/sound";

type NumField = { kind: "number"; key: string; label: string; hint?: string; min?: number; max?: number; suffix?: string };
type BoolField = { kind: "bool"; key: string; label: string; hint?: string };
type TextField = { kind: "text" | "date"; key: string; label: string; hint?: string };
type SelectField = { kind: "select"; key: string; label: string; options: Array<{ value: string; label: string }>; numeric?: boolean };
type F = NumField | BoolField | TextField | SelectField;

const SECTIONS: Array<{ section: SettingsSection; eyebrow: string; title: string; fields: F[] }> = [
  {
    section: "booking",
    eyebrow: "// room booking",
    title: "Booking rules",
    fields: [
      { kind: "number", key: "defaultDurationMinutes", label: "Default session length", suffix: "min", min: 15 },
      { kind: "select", key: "slotIncrementMinutes", label: "Slot increments", numeric: true, options: [15, 30, 60].map((v) => ({ value: String(v), label: `${v} minutes` })) },
      { kind: "number", key: "minDurationMinutes", label: "Minimum duration", suffix: "min" },
      { kind: "number", key: "maxDurationMinutes", label: "Maximum duration", suffix: "min" },
      { kind: "number", key: "dailyLimit", label: "Bookings per member per day" },
      { kind: "number", key: "weeklyLimit", label: "Bookings per member per week" },
      { kind: "number", key: "maxAdvanceDays", label: "Book up to", suffix: "days ahead" },
      { kind: "number", key: "minNoticeMinutes", label: "Minimum notice", suffix: "min" },
      { kind: "number", key: "cancellationCutoffMinutes", label: "Cancellation cutoff", suffix: "min before" },
      { kind: "number", key: "bufferMinutes", label: "Buffer between sessions", suffix: "min" },
      { kind: "number", key: "maxParticipants", label: "Max participants per booking" },
      { kind: "number", key: "checkInEarlyMinutes", label: "Check-in opens", suffix: "min early" },
      { kind: "number", key: "noShowGraceMinutes", label: "No-show after", suffix: "min past end" },
      { kind: "bool", key: "requireApproval", label: "Bookings need admin approval", hint: "New bookings start as pending until an admin approves." },
    ],
  },
  {
    section: "membership",
    eyebrow: "// people",
    title: "Membership",
    fields: [{ kind: "bool", key: "requireApproval", label: "New members need approval", hint: "Strongly recommended — only approved Dhwani members can book the room." }],
  },
  {
    section: "bands",
    eyebrow: "// bands",
    title: "Band rules",
    fields: [
      { kind: "bool", key: "requireApproval", label: "New bands need approval" },
      { kind: "number", key: "maxBandsPerMember", label: "Bands per member" },
      { kind: "number", key: "maxMembersPerBand", label: "Members per band" },
    ],
  },
  {
    section: "visibility",
    eyebrow: "// privacy",
    title: "Member visibility",
    fields: [
      { kind: "bool", key: "showBookerNames", label: "Show who booked each slot", hint: "Off: members see “Reserved” instead of names." },
      { kind: "bool", key: "directoryEnabled", label: "Member directory enabled" },
    ],
  },
  {
    section: "activity",
    eyebrow: "// contribution graph",
    title: "Activity graph",
    fields: [
      { kind: "number", key: "minCountedMinutes", label: "Shortest session that counts", suffix: "min" },
      { kind: "bool", key: "countEvents", label: "Event participation counts as activity" },
    ],
  },
  {
    section: "notifications",
    eyebrow: "// notifications",
    title: "Notifications",
    fields: [
      { kind: "number", key: "reminderMinutesBefore", label: "Booking reminder", suffix: "min before" },
      { kind: "bool", key: "notifyAdminsOnPending", label: "Alert admins about pending items" },
    ],
  },
  {
    section: "meetings",
    eyebrow: "// meetings",
    title: "Meeting reminders",
    fields: [
      { kind: "number", key: "firstReminderMinutes", label: "First reminder", suffix: "min before (0 = off)" },
      { kind: "number", key: "secondReminderMinutes", label: "Second reminder", suffix: "min before (0 = off)" },
    ],
  },
  {
    section: "club",
    eyebrow: "// identity",
    title: "Club & academic calendar",
    fields: [
      { kind: "text", key: "name", label: "Club name" },
      { kind: "text", key: "fullName", label: "Full name" },
      { kind: "text", key: "tagline", label: "Tagline" },
      { kind: "text", key: "academicYear", label: "Academic year label" },
      { kind: "date", key: "academicYearStart", label: "Academic year starts" },
      { kind: "text", key: "semesterName", label: "Semester name" },
      { kind: "date", key: "semesterStart", label: "Semester starts" },
      { kind: "date", key: "semesterEnd", label: "Semester ends" },
      { kind: "text", key: "instagramUrl", label: "Instagram URL" },
      { kind: "text", key: "youtubeUrl", label: "YouTube URL" },
    ],
  },
];

function SectionForm({ section, eyebrow, title, fields, initial }: (typeof SECTIONS)[number] & { initial: Record<string, unknown> }) {
  const router = useRouter();
  const [values, setValues] = React.useState<Record<string, unknown>>(initial);
  const [saving, setSaving] = React.useState(false);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);
  const set = (k: string, v: unknown) => setValues((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setSaving(true);
    const res = await updateSettingsAction(section, values);
    setSaving(false);
    if (!res.ok) {
      play("error");
      toast.error(res.error);
      return;
    }
    play("success");
    toast.success(`${title} saved`);
    router.refresh();
  };
  const bools = fields.filter((f): f is BoolField => f.kind === "bool");
  const rest = fields.filter((f) => f.kind !== "bool");
  return (
    <Card>
      <CardHeader
        eyebrow={eyebrow}
        title={title}
        action={
          <Button size="sm" onClick={save} loading={saving} disabled={!dirty} data-sound="success">
            <Save /> Save
          </Button>
        }
      />
      <div className="p-5 pt-4">
        {rest.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {rest.map((f) =>
              f.kind === "number" ? (
                <Field key={f.key} label={f.label} hint={f.suffix}>
                  <Input type="number" inputMode="numeric" value={String(values[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value === "" ? "" : Number(e.target.value))} />
                </Field>
              ) : f.kind === "select" ? (
                <Field key={f.key} label={f.label}>
                  <Select value={String(values[f.key] ?? "")} onChange={(e) => set(f.key, f.numeric ? Number(e.target.value) : e.target.value)}>
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field key={f.key} label={f.label}>
                  <Input type={f.kind === "date" ? "date" : "text"} value={String(values[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} />
                </Field>
              ),
            )}
          </div>
        ) : null}
        {bools.length ? (
          <div className="mt-2 divide-y divide-line">
            {bools.map((f) => (
              <SwitchRow key={f.key} label={f.label} description={f.hint} checked={Boolean(values[f.key])} onCheckedChange={(v) => set(f.key, v)} />
            ))}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

export function SettingsForms({ settings }: { settings: Settings }) {
  return (
    <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
      {SECTIONS.map((s) => (
        <SectionForm key={s.section} {...s} initial={settings[s.section] as unknown as Record<string, unknown>} />
      ))}
    </div>
  );
}
