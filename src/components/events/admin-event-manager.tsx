"use client";
import * as React from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, Pencil, Plus, Search, Send, Trash2, Undo2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Input, Segmented, Switch } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import {
  addParticipantAction,
  cancelEventAction,
  completeEventAction,
  markRegistrantAttendedAction,
  publishEventAction,
  removeParticipantAction,
  searchLineupCandidatesAction,
  setParticipantAttendedAction,
  setRegistrationOpenAction,
  unpublishEventAction,
} from "@/server/actions/events";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "./use-action";
import { EventForm, type EventFormValues } from "./event-form";
import { PARTICIPANT_ROLE_LABELS, STATUS_TONE } from "./labels";

type Role = keyof typeof PARTICIPANT_ROLE_LABELS;
export type ManagerPerson = {
  participantId: string;
  role: Role;
  attended: boolean;
  kind: "member" | "band";
  name: string;
  image: string | null;
};
export type ManagerRegistration = {
  userId: string;
  status: "going" | "interested" | "cancelled";
  name: string;
  email: string;
  image: string | null;
  attended: boolean;
};

export function AdminEventManager({
  event,
  status,
  started,
  isOver,
  slug,
  people,
  registrations,
}: {
  event: EventFormValues & { id: string };
  status: "draft" | "published" | "cancelled" | "completed";
  started: boolean;
  isOver: boolean;
  slug: string;
  people: ManagerPerson[];
  registrations: ManagerRegistration[];
}) {
  const { exec, pending } = useAction();
  const [editing, setEditing] = React.useState(false);
  const [regOpen, setRegOpen] = React.useState(event.registrationOpen);
  React.useEffect(() => setRegOpen(event.registrationOpen), [event.registrationOpen]);

  return (
    <div className="space-y-6">
      {/* control strip */}
      <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[status]} className="capitalize">
            {status}
          </Badge>
          <span className="text-sm text-ink-3">{formatDateTime(new Date(event.startsAt))}</span>
          <Link href={`/events/${slug}`} className="inline-flex items-center gap-1 text-sm text-ink-2 underline-offset-4 hover:underline">
            Member view <ExternalLink className="size-3.5" />
          </Link>
        </div>
        <div className="flex flex-wrap gap-2">
          <Modal
            open={editing}
            onOpenChange={setEditing}
            title="Edit event"
            size="lg"
            trigger={
              <Button variant="outline" size="sm">
                <Pencil /> Edit
              </Button>
            }
          >
            <EventForm initial={event} onDone={() => setEditing(false)} />
          </Modal>
          {status === "draft" ? (
            <Button size="sm" loading={pending === "pub"} data-sound="off" onClick={() => exec("pub", () => publishEventAction(event.id), { sound: "book" })}>
              <Send /> Publish
            </Button>
          ) : null}
          {status === "published" ? (
            <>
              <Button variant="secondary" size="sm" loading={pending === "unpub"} onClick={() => exec("unpub", () => unpublishEventAction(event.id))}>
                <Undo2 /> Unpublish
              </Button>
              {started ? (
                <Button size="sm" loading={pending === "done"} onClick={() => exec("done", () => completeEventAction(event.id))}>
                  <CheckCircle2 /> Mark completed
                </Button>
              ) : null}
            </>
          ) : null}
          {status === "draft" || status === "published" ? (
            <ConfirmDialog
              trigger={
                <Button variant="danger" size="sm">
                  <XCircle /> Cancel event
                </Button>
              }
              title="Cancel this event?"
              description="Everyone who RSVP’d and the lineup are notified."
              confirmLabel="Cancel event"
              tone="danger"
              reason={{ label: "Reason (shared with members)", placeholder: "Venue unavailable…" }}
              onConfirm={async (reason) => (await exec("cancel", () => cancelEventAction(event.id, reason || undefined))).ok}
            />
          ) : null}
        </div>
      </Card>

      {status === "published" && !isOver ? (
        <Card className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-semibold">Registration open</p>
            <p className="text-xs text-ink-3">Turn off to stop new RSVPs.</p>
          </div>
          <Switch
            checked={regOpen}
            aria-label="Registration open"
            onCheckedChange={async (v) => {
              setRegOpen(v);
              const r = await exec("reg", () => setRegistrationOpenAction(event.id, v), { success: v ? "Registration opened" : "Registration closed", sound: false });
              if (!r.ok) setRegOpen(!v);
            }}
          />
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <LineupManager eventId={event.id} people={people} started={started} />
        <RegistrationsTable eventId={event.id} rows={registrations} started={started} />
      </div>
    </div>
  );
}

type Candidate = { id: string; name: string; image: string | null; sub: string };

function LineupManager({ eventId, people, started }: { eventId: string; people: ManagerPerson[]; started: boolean }) {
  const { exec, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [role, setRole] = React.useState<Role>("performer");
  const [results, setResults] = React.useState<{ members: Candidate[]; bands: Candidate[] }>({ members: [], bands: [] });
  const [searching, setSearching] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearching(true);
    const t = setTimeout(async () => {
      const r = await searchLineupCandidatesAction(q);
      if (cancelled) return;
      setSearching(false);
      if (r.ok) setResults(r.data);
      else toast.error(r.error);
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);

  const add = async (kind: "member" | "band", id: string) => {
    await exec(`add-${id}`, () => addParticipantAction({ eventId, role, ...(kind === "member" ? { userId: id } : { bandId: id }) }), {
      sound: "strum",
    });
  };

  const byRole = (Object.keys(PARTICIPANT_ROLE_LABELS) as Role[]).map((r) => ({ r, rows: people.filter((p) => p.role === r) }));

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="label-mono">// lineup & teams</p>
          <h2 className="text-xl font-semibold">Lineup</h2>
        </div>
        <Modal
          open={open}
          onOpenChange={setOpen}
          title="Add to lineup"
          description="Performers, organisers, volunteers or crew — a member or a whole band."
          trigger={
            <Button size="sm">
              <Plus /> Add
            </Button>
          }
        >
          <div className="space-y-4">
            <Segmented
              aria-label="Role"
              value={role}
              onChange={setRole}
              options={(Object.keys(PARTICIPANT_ROLE_LABELS) as Role[]).map((r) => ({ value: r, label: r[0]!.toUpperCase() + r.slice(1) }))}
              className="flex w-full [&>button]:flex-1"
            />
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members or bands" className="pl-10" autoFocus />
            </label>
            {(["bands", "members"] as const).map((k) =>
              results[k].length > 0 ? (
                <div key={k}>
                  <p className="label-mono mb-2">// {k}</p>
                  <ul className="space-y-1">
                    {results[k].map((c) => (
                      <li key={c.id} className="flex items-center gap-3 rounded-xl p-2 hover:bg-surface-2">
                        <Avatar name={c.name} src={c.image} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{c.name}</span>
                          <span className="text-xs capitalize text-ink-3">{c.sub.replace("_", " ")}</span>
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={pending === `add-${c.id}`}
                          data-sound="off"
                          onClick={() => add(k === "bands" ? "band" : "member", c.id)}
                        >
                          Add
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
            {!searching && results.members.length === 0 && results.bands.length === 0 ? (
              <p className="py-4 text-center text-sm text-ink-3">No matches.</p>
            ) : null}
          </div>
        </Modal>
      </div>
      {people.length === 0 ? (
        <p className="rounded-2xl bg-surface-2 p-4 text-sm text-ink-3">No one in the lineup yet.</p>
      ) : (
        <div className="space-y-4">
          {byRole
            .filter((g) => g.rows.length > 0)
            .map(({ r, rows }) => (
              <div key={r}>
                <p className="label-mono mb-2">{PARTICIPANT_ROLE_LABELS[r]}</p>
                <ul className="space-y-1.5">
                  {rows.map((p) => (
                    <li key={p.participantId} className="flex items-center gap-3 rounded-xl border border-line p-2">
                      <Avatar name={p.name} src={p.image} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{p.name}</span>
                        <span className="text-xs text-ink-3">{p.kind === "band" ? "Band" : "Member"}</span>
                      </span>
                      {started ? (
                        <label className="flex items-center gap-2 text-xs text-ink-3">
                          Attended
                          <Switch
                            checked={p.attended}
                            aria-label={`${p.name} attended`}
                            onCheckedChange={(v) =>
                              exec(`att-${p.participantId}`, () => setParticipantAttendedAction(p.participantId, v), {
                                success: v ? "Attendance recorded — activity credited" : "Attendance removed",
                                sound: v ? "success" : "toggle",
                              })
                            }
                          />
                        </label>
                      ) : null}
                      <ConfirmDialog
                        trigger={
                          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${p.name}`}>
                            <Trash2 />
                          </Button>
                        }
                        title={`Remove ${p.name}?`}
                        confirmLabel="Remove"
                        tone="danger"
                        onConfirm={async () => (await exec(`rm-${p.participantId}`, () => removeParticipantAction(p.participantId))).ok}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </Card>
  );
}

function RegistrationsTable({ eventId, rows, started }: { eventId: string; rows: ManagerRegistration[]; started: boolean }) {
  const { exec } = useAction();
  const [filter, setFilter] = React.useState<"going" | "interested" | "all">("going");
  const shown = rows.filter((r) => (filter === "all" ? r.status !== "cancelled" : r.status === filter));
  const counts = {
    going: rows.filter((r) => r.status === "going").length,
    interested: rows.filter((r) => r.status === "interested").length,
  };
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="label-mono">// guest list</p>
          <h2 className="text-xl font-semibold">Registrations</h2>
        </div>
        <Segmented
          aria-label="Filter registrations"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "going", label: `Going ${counts.going}` },
            { value: "interested", label: `Interested ${counts.interested}` },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl bg-surface-2 p-4 text-sm text-ink-3">No registrations here yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((r) => (
            <li key={r.userId} className="flex items-center gap-3 py-2.5">
              <Avatar name={r.name} src={r.image} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{r.name}</span>
                <span className="block truncate text-xs text-ink-3">{r.email}</span>
              </span>
              <Badge tone={r.status === "going" ? "lime" : "neutral"} className="capitalize">
                {r.status}
              </Badge>
              {started ? (
                <Switch
                  checked={r.attended}
                  aria-label={`${r.name} attended`}
                  onCheckedChange={(v) =>
                    exec(`reg-${r.userId}`, () => markRegistrantAttendedAction(eventId, r.userId, v), {
                      success: (d) => (v ? (d.recorded ? "Marked attended" : "Saved (event activity counting is off)") : "Attendance removed"),
                      sound: v ? "success" : "toggle",
                    })
                  }
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!started ? <p className={cn("mt-3 text-xs text-ink-3")}>Attendance can be marked once the event starts.</p> : null}
    </Card>
  );
}
