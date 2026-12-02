"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bold,
  CalendarClock,
  Eye,
  FlaskConical,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Megaphone,
  Paperclip,
  Save,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/primitives";
import { ChipGroup, Field, Input, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { useAction } from "@/components/events/use-action";
import {
  campaignCountAction,
  countRecipientsAction,
  previewCampaignAction,
  saveCampaignDraftAction,
  scheduleCampaignAction,
  searchRecipientsAction,
  sendCampaignNowAction,
  sendTestEmailAction,
} from "@/server/actions/communications";
import { AUDIENCE_LABELS, LARGE_SEND_THRESHOLD, type CampaignAudience } from "@/lib/validation/communications";
import { fromLocal, parseHm } from "@/lib/time";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";

export type ComposerDraft = {
  id: string;
  subject: string;
  body: string;
  audience: CampaignAudience;
  audienceYear: number | null;
  audienceBandIds: string[];
  selected: Array<{ id: string; name: string }>;
};

type Person = { id: string; name: string; image: string | null; entryYear: number | null };

const AUDIENCE_ORDER: CampaignAudience[] = [
  "all_active",
  "core_team",
  "band_leaders",
  "bands",
  "academic_year",
  "selected",
  "all_registered",
];

const STARTER = `## Hello Dhwani!

Write your message here. You can use:

- **bold** and *italic* text
- bullet lists and [links](https://example.com)

> ! Notices like this one stand out in coral.

See you in the music room.`;

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function CampaignComposer({
  bands,
  years,
  draft,
}: {
  bands: Array<{ id: string; name: string }>;
  years: number[];
  draft?: ComposerDraft | null;
}) {
  const router = useRouter();
  const { exec, pending } = useAction();
  const [campaignId, setCampaignId] = React.useState<string | null>(draft?.id ?? null);
  const [subject, setSubject] = React.useState(draft?.subject ?? "");
  const [body, setBody] = React.useState(draft?.body ?? STARTER);
  const [audience, setAudience] = React.useState<CampaignAudience>(draft?.audience ?? "all_active");
  const [year, setYear] = React.useState<number | null>(draft?.audienceYear ?? years.at(-1) ?? null);
  const [bandIds, setBandIds] = React.useState<string[]>(draft?.audienceBandIds ?? []);
  const [selected, setSelected] = React.useState<Array<{ id: string; name: string }>>(draft?.selected ?? []);
  const [count, setCount] = React.useState<{ n: number; sample: string[]; loading: boolean }>({ n: 0, sample: [], loading: true });
  const [previewHtml, setPreviewHtml] = React.useState("");
  const [tab, setTab] = React.useState<"write" | "preview">("write");
  const [confirm, setConfirm] = React.useState<{ count: number } | null>(null);
  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const bodyRef = React.useRef<HTMLTextAreaElement>(null);

  const audiencePayload = React.useMemo(
    () => ({
      audience,
      audienceYear: audience === "academic_year" ? year : null,
      audienceBandIds: audience === "bands" ? bandIds : [],
      selectedUserIds: audience === "selected" ? selected.map((s) => s.id) : [],
    }),
    [audience, year, bandIds, selected],
  );

  // Live exact recipient count
  const debAudience = useDebounced(audiencePayload, 250);
  React.useEffect(() => {
    let live = true;
    setCount((c) => ({ ...c, loading: true }));
    const incomplete =
      (debAudience.audience === "bands" && debAudience.audienceBandIds.length === 0) ||
      (debAudience.audience === "selected" && debAudience.selectedUserIds.length === 0) ||
      (debAudience.audience === "academic_year" && !debAudience.audienceYear);
    if (incomplete) {
      setCount({ n: 0, sample: [], loading: false });
      return;
    }
    countRecipientsAction(debAudience).then((r) => {
      if (!live) return;
      setCount(r.ok ? { n: r.data.count, sample: r.data.sample, loading: false } : { n: 0, sample: [], loading: false });
    });
    return () => {
      live = false;
    };
  }, [debAudience]);

  // Live preview through the real branded template (sanitised on the server)
  const debSubject = useDebounced(subject, 350);
  const debBody = useDebounced(body, 350);
  React.useEffect(() => {
    let live = true;
    previewCampaignAction({ subject: debSubject, body: debBody }).then((r) => {
      if (live && r.ok) setPreviewHtml(r.data.html);
    });
    return () => {
      live = false;
    };
  }, [debSubject, debBody]);

  const wrap = (before: string, after = before, placeholder = "text") => {
    const el = bodyRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const sel = body.slice(s, e) || placeholder;
    const next = body.slice(0, s) + before + sel + after + body.slice(e);
    setBody(next);
    play("tap");
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, s + before.length + sel.length);
    });
  };
  const linePrefix = (prefix: string) => {
    const el = bodyRef.current;
    if (!el) return;
    const s = el.selectionStart;
    const lineStart = body.lastIndexOf("\n", s - 1) + 1;
    setBody(body.slice(0, lineStart) + prefix + body.slice(lineStart));
    play("tap");
    requestAnimationFrame(() => el.focus());
  };
  const insertLink = (label = "link text", fallback = "https://") => {
    const url = window.prompt("Link (https://…)", fallback);
    if (!url) return;
    if (!/^https?:\/\//.test(url)) {
      toast.error("Links must start with https://");
      return;
    }
    wrap("[", `](${url})`, label);
  };

  const save = async (opts: { quiet?: boolean } = {}): Promise<string | null> => {
    const r = await exec(
      "save",
      () =>
        saveCampaignDraftAction({
          campaignId: campaignId ?? undefined,
          subject,
          body,
          audience: audiencePayload,
        }),
      { success: opts.quiet ? false : "Draft saved", sound: opts.quiet ? false : "success", refresh: !opts.quiet },
    );
    if (!r.ok) return null;
    setCampaignId(r.data.id);
    return r.data.id;
  };

  const startSend = async () => {
    const id = await save({ quiet: true });
    if (!id) return;
    const r = await campaignCountAction(id);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    if (r.data.count === 0) {
      play("error");
      toast.error("No eligible recipients in this group.");
      return;
    }
    setConfirm({ count: r.data.count });
  };

  const disabled = subject.trim().length < 3 || body.trim().length === 0;


  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem] [&>*]:min-w-0">
      <div className="space-y-5">
        <Card className="p-5">
          <p className="label-mono mb-1">// 01 · recipients</p>
          <h2 className="mb-4 text-xl font-semibold">Who gets it</h2>
          <ChipGroup
            aria-label="Recipient group"
            multiple={false}
            value={[audience]}
            onChange={(v) => v[0] && setAudience(v[0])}
            options={AUDIENCE_ORDER.map((a) => ({ value: a, label: AUDIENCE_LABELS[a] }))}
          />
          <div className="mt-4 space-y-3">
            {audience === "academic_year" ? (
              <Field label="Batch" hint="Members whose college entry year matches.">
                <ChipGroup
                  aria-label="Batch"
                  multiple={false}
                  value={year ? [String(year)] : []}
                  onChange={(v) => setYear(v[0] ? Number(v[0]) : null)}
                  options={years.map((y) => ({ value: String(y), label: `K${String(y).slice(-2)}` }))}
                />
              </Field>
            ) : null}
            {audience === "bands" ? (
              <Field label="Bands">
                {bands.length === 0 ? (
                  <p className="text-sm text-ink-3">No approved bands yet.</p>
                ) : (
                  <ChipGroup aria-label="Bands" value={bandIds} onChange={setBandIds} options={bands.map((b) => ({ value: b.id, label: b.name }))} />
                )}
              </Field>
            ) : null}
            {audience === "selected" ? <MemberPicker value={selected} onChange={setSelected} /> : null}
            {audience === "all_registered" ? (
              <p className="flex items-start gap-2 rounded-xl bg-amber/10 p-3 text-sm text-amber">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Includes members still awaiting approval. Rejected, suspended and removed accounts are always excluded.
              </p>
            ) : null}
          </div>
          <RecipientMeter count={count.n} loading={count.loading} sample={count.sample} />
        </Card>

        <Card className="p-5">
          <p className="label-mono mb-1">// 02 · message</p>
          <h2 className="mb-4 text-xl font-semibold">Compose</h2>
          <Field label="Subject">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} placeholder="General body meeting this Friday, 6 PM" />
          </Field>
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Body</span>
              <div className="xl:hidden">
                <SegTabs value={tab} onChange={setTab} />
              </div>
            </div>
            <div className={cn(tab === "preview" && "max-xl:hidden")}>
              <div className="flex flex-wrap gap-1 rounded-t-2xl border border-b-0 border-line bg-surface-2 p-1.5" role="toolbar" aria-label="Formatting">
                <ToolBtn label="Heading" onClick={() => linePrefix("## ")}>
                  <Heading2 />
                </ToolBtn>
                <ToolBtn label="Bold" onClick={() => wrap("**")}>
                  <Bold />
                </ToolBtn>
                <ToolBtn label="Italic" onClick={() => wrap("*")}>
                  <Italic />
                </ToolBtn>
                <ToolBtn label="Bulleted list" onClick={() => linePrefix("- ")}>
                  <List />
                </ToolBtn>
                <ToolBtn label="Numbered list" onClick={() => linePrefix("1. ")}>
                  <ListOrdered />
                </ToolBtn>
                <ToolBtn label="Link" onClick={() => insertLink()}>
                  <Link2 />
                </ToolBtn>
                <ToolBtn label="Important notice" onClick={() => linePrefix("> ! ")}>
                  <Megaphone />
                </ToolBtn>
                <ToolBtn label="Attachment link" onClick={() => insertLink("📎 Attachment", "https://drive.google.com/")}>
                  <Paperclip />
                </ToolBtn>
              </div>
              <Textarea
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={20_000}
                className="min-h-80 rounded-t-none font-mono text-[13px] leading-relaxed"
                aria-label="Email body (Markdown)"
              />
              <p className="mt-1.5 text-xs text-ink-3">
                Markdown: <code>##</code> heading, <code>**bold**</code>, <code>- list</code>, <code>[text](https://…)</code>, <code>{"> !"}</code> notice. HTML is
                shown as text, never run.
              </p>
            </div>
            <div className={cn("xl:hidden", tab === "write" && "hidden")}>
              <PreviewFrame html={previewHtml} />
            </div>
          </div>
        </Card>

        <Card className="sticky bottom-3 z-10 flex items-center gap-1.5 bg-surface/95 p-2 shadow-2xl backdrop-blur-xl sm:gap-2 sm:p-3">
          <Button variant="secondary" onClick={() => save()} loading={pending === "save"} disabled={disabled}>
            <Save /> <span className="max-sm:sr-only">Save draft</span>
          </Button>
          <Button
            variant="secondary"
            disabled={disabled}
            loading={pending === "test"}
            onClick={async () => {
              const id = await save({ quiet: true });
              if (!id) return;
              await exec("test", () => sendTestEmailAction(id), { success: (d) => `Test email queued to ${d.to}`, refresh: false });
            }}
          >
            <FlaskConical /> <span className="max-sm:sr-only">Send test to me</span>
          </Button>
          <Button variant="outline" disabled={disabled} onClick={() => setScheduleOpen(true)}>
            <CalendarClock /> <span className="max-sm:sr-only">Schedule</span>
          </Button>
          <span className="flex-1" />
          <Button disabled={disabled || count.n === 0} onClick={startSend} data-sound="off">
            <Send /> Send now{count.n ? ` · ${count.n}` : ""}
          </Button>
        </Card>
      </div>

      <div className="hidden xl:block">
        <div className="sticky top-6 space-y-2">
          <p className="label-mono flex items-center gap-2">
            <Eye className="size-3.5" /> live preview
          </p>
          <PreviewFrame html={previewHtml} />
        </div>
      </div>

      {confirm ? (
        <Modal
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Send this email?"
          size="sm"
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Not yet
              </Button>
              <Button
                variant={confirm.count > LARGE_SEND_THRESHOLD ? "coral" : "primary"}
                loading={pending === "send"}
                onClick={async () => {
                  const r = await exec(
                    "send",
                    () => sendCampaignNowAction({ campaignId: campaignId!, expectedCount: confirm.count }),
                    { sound: "strum", success: (d) => `Sending to ${d.recipientCount} members` },
                  );
                  if (r.ok) {
                    setConfirm(null);
                    router.push(`/admin/communications/${campaignId}`);
                  }
                }}
              >
                <Send /> Send to {confirm.count}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm">
            <div className="rounded-2xl bg-surface-2 p-4">
              <p className="label-mono">subject</p>
              <p className="mt-1 font-semibold">{subject}</p>
              <p className="label-mono mt-3">recipients</p>
              <p className="mt-1">
                <span className="text-3xl font-semibold tabular-nums">{confirm.count}</span>{" "}
                <span className="text-ink-2">· {AUDIENCE_LABELS[audience]}</span>
              </p>
            </div>
            {confirm.count > LARGE_SEND_THRESHOLD ? (
              <p className="flex items-start gap-2 rounded-xl bg-coral/10 p-3 text-coral">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                This is a large send. Double-check the subject, links and audience — it can’t be recalled.
              </p>
            ) : null}
            <p className="text-ink-3">Each member receives their own copy; no one sees anyone else’s address. Delivery runs in the background.</p>
          </div>
        </Modal>
      ) : null}

      {scheduleOpen ? (
        <ScheduleModal
          onClose={() => setScheduleOpen(false)}
          onSchedule={async (at) => {
            const id = await save({ quiet: true });
            if (!id) return false;
            const r = await exec("schedule", () => scheduleCampaignAction({ campaignId: id, scheduledAt: at.toISOString() }), {
              success: "Scheduled",
            });
            if (r.ok) router.push("/admin/communications?tab=history");
            return r.ok;
          }}
        />
      ) : null}
    </div>
  );
}

function SegTabs({ value, onChange }: { value: "write" | "preview"; onChange: (v: "write" | "preview") => void }) {
  return (
    <div className="inline-flex rounded-full bg-surface-2 p-1 text-[13px]">
      {(["write", "preview"] as const).map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={cn("h-7 rounded-full px-3 capitalize", value === v ? "bg-surface text-ink shadow-sm" : "text-ink-3")}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      data-sound="off"
      className="flex size-8 items-center justify-center rounded-lg text-ink-2 transition hover:bg-surface hover:text-ink active:scale-90 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

export function PreviewFrame({ html, className }: { html: string; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-3xl border border-line bg-[#0b0b0a] shadow-xl", className)}>
      <div className="flex items-center gap-1.5 border-b border-white/10 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="ml-2 font-mono text-[10px] uppercase tracking-widest text-white/40">inbox preview</span>
      </div>
      {/* sandbox="" : no scripts, no forms, no navigation out of the frame */}
      <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[34rem] w-full bg-[#0b0b0a]" />
    </div>
  );
}

function RecipientMeter({ count, loading, sample }: { count: number; loading: boolean; sample: string[] }) {
  const large = count > LARGE_SEND_THRESHOLD;
  return (
    <div
      className={cn(
        "mt-5 flex items-center gap-4 rounded-2xl p-4 transition-colors",
        large ? "bg-coral/10 ring-1 ring-coral/30" : "bg-surface-2",
      )}
      aria-live="polite"
    >
      <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl", large ? "bg-coral text-coral-ink" : "bg-lime text-lime-ink")}>
        <Users className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <span className={cn("text-3xl font-semibold tabular-nums transition-opacity", loading && "opacity-40")}>{count}</span>
          <span className="text-sm text-ink-2">{count === 1 ? "recipient" : "recipients"} · exact</span>
        </p>
        <p className="truncate text-xs text-ink-3">
          {sample.length ? `${sample.join(", ")}${count > sample.length ? ` +${count - sample.length} more` : ""}` : "Nobody matches yet."}
        </p>
      </div>
      {large ? <Badge tone="coral">Large send</Badge> : null}
    </div>
  );
}

function MemberPicker({
  value,
  onChange,
}: {
  value: Array<{ id: string; name: string }>;
  onChange: (v: Array<{ id: string; name: string }>) => void;
}) {
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Person[]>([]);
  const dq = useDebounced(q, 200);
  React.useEffect(() => {
    let live = true;
    searchRecipientsAction(dq).then((r) => live && r.ok && setResults(r.data));
    return () => {
      live = false;
    };
  }, [dq]);
  const picked = new Set(value.map((v) => v.id));
  return (
    <div className="space-y-2">
      {value.length ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((p) => (
            <span key={p.id} className="inline-flex h-8 items-center gap-1 rounded-full bg-lime/20 pl-3 pr-1 text-sm text-lime-text">
              {p.name}
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                className="flex size-6 items-center justify-center rounded-full hover:bg-lime/30"
                onClick={() => onChange(value.filter((v) => v.id !== p.id))}
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search active members by name" className="pl-9" aria-label="Search members" />
      </div>
      <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-2xl bg-surface-2">
        {results.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              disabled={picked.has(p.id)}
              onClick={() => onChange([...value, { id: p.id, name: p.name }])}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-surface-3 disabled:opacity-40"
            >
              <span>{p.name}</span>
              {p.entryYear ? <span className="font-mono text-[11px] text-ink-3">K{String(p.entryYear).slice(-2)}</span> : null}
            </button>
          </li>
        ))}
        {results.length === 0 ? <li className="px-4 py-3 text-sm text-ink-3">No matching active members.</li> : null}
      </ul>
    </div>
  );
}

function ScheduleModal({ onClose, onSchedule }: { onClose: () => void; onSchedule: (at: Date) => Promise<boolean> }) {
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("18:00");
  const [busy, setBusy] = React.useState(false);
  const at = date && /^\d{2}:\d{2}$/.test(time) ? fromLocal(date, parseHm(time)) : null;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title="Schedule send"
      description="Times are in IST (Asia/Kolkata). Recipients are worked out at send time."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={!at}
            onClick={async () => {
              if (!at) return;
              setBusy(true);
              const ok = await onSchedule(at);
              setBusy(false);
              if (ok) onClose();
            }}
          >
            <CalendarClock /> Schedule
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time (IST)">
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
