"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Link2, Search, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Select, SwitchRow, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/primitives";
import { createMeetingAction, updateMeetingAction } from "@/server/actions/meetings";
import { searchActiveMembersAction } from "@/server/actions/admin-members";
import { addDays, localDateOf } from "@/lib/time";
import { play } from "@/lib/sound";
import { MEETING_AUDIENCES, MEETING_TYPES, type MeetingAudience, type MeetingType } from "@/lib/validation/meeting";
import { MEETING_AUDIENCE_LABELS, MEETING_TYPE_LABELS } from "./labels";

export type MeetingFormInitial = {
  id: string;
  title: string;
  description: string | null;
  type: MeetingType;
  location: string;
  agenda: string | null;
  attachmentUrl: string | null;
  audience: MeetingAudience;
  bandId: string | null;
  mandatory: boolean;
  isDraft: boolean;
  participants: Array<{ userId: string; name: string }>;
};

type Person = { userId: string; name: string; image?: string | null };

/**
 * Schedule (create) or edit a meeting. Times are IST. Editing never changes the time —
 * that goes through Reschedule so reminders and notifications stay correct.
 */
export function MeetingForm({
  bands,
  initial,
  onDone,
}: {
  bands: Array<{ id: string; name: string }>;
  initial?: MeetingFormInitial;
  onDone?: () => void;
}) {
  const router = useRouter();
  const editing = Boolean(initial);
  const canChangeAudience = !initial || initial.isDraft;
  const [busy, setBusy] = React.useState<"draft" | "publish" | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [v, setV] = React.useState({
    title: initial?.title ?? "",
    description: initial?.description ?? "",
    type: initial?.type ?? ("general" as MeetingType),
    location: initial?.location ?? "Dhwani Music Room",
    agenda: initial?.agenda ?? "",
    attachmentUrl: initial?.attachmentUrl ?? "",
    audience: initial?.audience ?? ("all_active" as MeetingAudience),
    bandId: initial?.bandId ?? bands[0]?.id ?? "",
    mandatory: initial?.mandatory ?? false,
    date: addDays(localDateOf(new Date()), 2),
    startTime: "18:00",
    endTime: "19:00",
  });
  const [people, setPeople] = React.useState<Person[]>(initial?.participants ?? []);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));

  // Sensible audience defaults when the type changes on a new meeting.
  const pickType = (t: MeetingType) => {
    set("type", t);
    if (!editing) {
      if (t === "core_team") set("audience", "core_team");
      else if (t === "band" && bands.length) set("audience", "band");
      else if (t === "general" || t === "announcement") set("audience", "all_active");
    }
  };

  const submit = async (publish: boolean) => {
    setErrors({});
    setBusy(publish ? "publish" : "draft");
    const shared = {
      title: v.title,
      description: v.description || null,
      type: v.type,
      location: v.location,
      agenda: v.agenda || null,
      attachmentUrl: v.attachmentUrl || null,
    };
    const audiencePart = canChangeAudience
      ? {
          audience: v.audience,
          bandId: v.audience === "band" ? v.bandId || null : null,
          participantIds: v.audience === "selected" ? people.map((p) => p.userId) : [],
        }
      : {};
    const res = initial
      ? await updateMeetingAction({ meetingId: initial.id, ...shared, ...audiencePart, mandatory: v.mandatory })
      : await createMeetingAction({
          ...shared,
          ...audiencePart,
          mandatory: v.mandatory,
          date: v.date,
          startTime: v.startTime,
          endTime: v.endTime,
          publish,
        });
    setBusy(null);
    if (!res.ok) {
      play("error");
      if (res.fields) setErrors(res.fields);
      toast.error(res.error);
      return;
    }
    play("success");
    toast.success(initial ? "Meeting updated" : publish ? "Published — invitations are on their way" : "Saved as draft");
    onDone?.();
    if (!initial && res.data && typeof res.data === "object" && "id" in res.data) {
      router.push(`/admin/meetings/${(res.data as { id: string }).id}`);
    } else router.refresh();
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(!editing);
      }}
    >
      <Field label="Meeting title" error={errors.title}>
        <Input value={v.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Fest lineup planning" maxLength={120} required />
      </Field>

      <Field label="Meeting type">
        <ChipGroup
          options={MEETING_TYPES.map((t) => ({ value: t, label: MEETING_TYPE_LABELS[t] }))}
          value={[v.type]}
          onChange={(next) => next[0] && pickType(next[0])}
          multiple={false}
        />
      </Field>

      {!editing ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date" error={errors.date}>
            <Input type="date" value={v.date} min={localDateOf(new Date())} onChange={(e) => set("date", e.target.value)} required />
          </Field>
          <Field label="Starts (IST)">
            <Input type="time" value={v.startTime} step={300} onChange={(e) => set("startTime", e.target.value)} required />
          </Field>
          <Field label="Ends (IST)" error={errors.endTime}>
            <Input type="time" value={v.endTime} step={300} onChange={(e) => set("endTime", e.target.value)} required />
          </Field>
        </div>
      ) : null}

      <Field label="Location">
        <Input value={v.location} onChange={(e) => set("location", e.target.value)} maxLength={160} required />
      </Field>

      <Field label="Description" optional>
        <Textarea rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} />
      </Field>

      <Field label="Agenda" optional hint="One item per line — start lines with “- ” for bullets.">
        <Textarea
          rows={5}
          value={v.agenda}
          onChange={(e) => set("agenda", e.target.value)}
          placeholder={"- Welcome & updates\n- Fest lineup\n- Budget"}
          maxLength={4000}
          className="font-mono text-[13px]"
        />
      </Field>

      <Field label="Meeting document" optional hint="Link to a Google Doc, slides or PDF (https).">
        <div className="relative">
          <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input
            className="pl-9"
            type="url"
            inputMode="url"
            value={v.attachmentUrl}
            onChange={(e) => set("attachmentUrl", e.target.value)}
            placeholder="https://docs.google.com/…"
          />
        </div>
      </Field>

      <fieldset className="space-y-3 rounded-2xl border border-line p-4">
        <legend className="label-mono px-1">// who&apos;s invited</legend>
        {canChangeAudience ? (
          <>
            <ChipGroup
              options={MEETING_AUDIENCES.filter((a) => a !== "band" || bands.length > 0).map((a) => ({
                value: a,
                label: MEETING_AUDIENCE_LABELS[a],
              }))}
              value={[v.audience]}
              onChange={(next) => next[0] && set("audience", next[0])}
              multiple={false}
            />
            {v.audience === "band" ? (
              <Field label="Band" error={errors.bandId}>
                <Select value={v.bandId} onChange={(e) => set("bandId", e.target.value)}>
                  {bands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {v.audience === "selected" ? <PeoplePicker value={people} onChange={setPeople} error={errors.participantIds} /> : null}
          </>
        ) : (
          <p className="text-sm text-ink-2">
            {MEETING_AUDIENCE_LABELS[v.audience]} — the audience is locked once a meeting is published.
          </p>
        )}
        <SwitchRow
          label="Attendance required"
          description="Invites and reminders reach members even if they muted meeting notifications."
          checked={v.mandatory}
          onCheckedChange={(c) => set("mandatory", c)}
        />
      </fieldset>

      <div className="sticky bottom-0 -mx-1 flex flex-wrap justify-end gap-2 bg-gradient-to-t from-surface via-surface to-transparent px-1 pb-1 pt-4">
        {editing ? (
          <Button type="submit" loading={busy !== null} data-sound="off">
            Save changes
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" loading={busy === "draft"} disabled={busy !== null} onClick={() => submit(false)} data-sound="off">
              Save draft
            </Button>
            <Button type="submit" loading={busy === "publish"} disabled={busy !== null} data-sound="off">
              <Send /> Publish &amp; invite
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

function PeoplePicker({ value, onChange, error }: { value: Person[]; onChange: (p: Person[]) => void; error?: string }) {
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Person[]>([]);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await searchActiveMembersAction(q.trim());
      setLoading(false);
      if (res.ok) setResults(res.data.map((m) => ({ userId: m.userId, name: m.name, image: m.image })));
    }, 220);
    return () => clearTimeout(t);
  }, [q]);
  const chosen = new Set(value.map((p) => p.userId));
  return (
    <Field label={`Participants (${value.length})`} error={error}>
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members by name" />
        </div>
        {results.length > 0 ? (
          <ul className="max-h-48 overflow-auto rounded-xl border border-line bg-surface p-1">
            {results.map((p) => (
              <li key={p.userId}>
                <button
                  type="button"
                  disabled={chosen.has(p.userId)}
                  onClick={() => {
                    onChange([...value, p]);
                    setQ("");
                  }}
                  className="flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm hover:bg-surface-2 disabled:opacity-40"
                >
                  <Avatar name={p.name} src={p.image} size="sm" />
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        ) : q.trim().length >= 2 && !loading ? (
          <p className="text-xs text-ink-3">No active members match.</p>
        ) : null}
        {value.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {value.map((p) => (
              <span key={p.userId} className="inline-flex items-center gap-1 rounded-full bg-surface-2 py-1 pl-3 pr-1 text-[13px]">
                {p.name}
                <button
                  type="button"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => onChange(value.filter((x) => x.userId !== p.userId))}
                  className="grid size-5 place-items-center rounded-full hover:bg-surface-3"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </Field>
  );
}
