"use client";
import * as React from "react";
import Link from "next/link";
import { Pencil, Plus, Search, Trash2, UserPlus, X } from "lucide-react";
import { BadgeGlyph, ClubBadgePill } from "@/components/badges/club-badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Avatar, BatchBadge, Card } from "@/components/ui/primitives";
import {
  BADGE_ICONS,
  BADGE_ICON_LABELS,
  BADGE_TONES,
  BADGE_TONE_LABELS,
  type BadgeIconKey,
  type BadgeToneKey,
} from "@/lib/badges";
import { batchBadge, cn } from "@/lib/utils";
import { searchActiveMembersAction } from "@/server/actions/admin-members";
import { assignBadgeAction, createBadgeAction, deleteBadgeAction, revokeBadgeAction, updateBadgeAction } from "@/server/actions/badges";
import type { BadgeWithHolders } from "@/server/services/badges";
import { useAdminAction } from "./use-admin-action";

type Candidate = { userId: string; name: string; email: string; image: string | null; entryYear: number | null };

function BadgeFormModal({
  mode,
  initial,
  trigger,
}: {
  mode: "create" | "edit";
  initial?: BadgeWithHolders;
  trigger: React.ReactNode;
}) {
  const { exec, pending } = useAdminAction();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(initial?.name ?? "");
  const [description, setDescription] = React.useState(initial?.description ?? "");
  const [icon, setIcon] = React.useState<BadgeIconKey>(initial?.icon ?? "award");
  const [tone, setTone] = React.useState<BadgeToneKey>(initial?.tone ?? "lime");
  const [sortOrder, setSortOrder] = React.useState(String(initial?.sortOrder ?? 100));

  React.useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setDescription(initial?.description ?? "");
    setIcon(initial?.icon ?? "award");
    setTone(initial?.tone ?? "lime");
    setSortOrder(String(initial?.sortOrder ?? 100));
  }, [open, initial]);

  const busy = pending === (initial ? `badge-edit:${initial.id}` : "badge-create");

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={mode === "create" ? "New club badge" : `Edit ${initial?.name}`}
      description="Badges highlight office-bearers and club roles across profiles and the directory."
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            loading={busy}
            disabled={name.trim().length < 2}
            onClick={async () => {
              const payload = {
                name: name.trim(),
                description: description.trim(),
                icon,
                tone,
                sortOrder: Number(sortOrder) || 100,
              };
              const res =
                mode === "create"
                  ? await exec("badge-create", () => createBadgeAction(payload), { success: `${payload.name} created` })
                  : await exec(`badge-edit:${initial!.id}`, () => updateBadgeAction(initial!.id, payload), {
                      success: `${payload.name} updated`,
                    });
              if (res.ok) setOpen(false);
            }}
          >
            {mode === "create" ? "Create badge" : "Save changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5">
          <span className="text-xs text-ink-3">Preview</span>
          <ClubBadgePill name={name.trim() || "Badge title"} icon={icon} tone={tone} />
        </div>
        <Field label="Title">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Joint Secretary, Drum Lead" maxLength={40} />
        </Field>
        <Field label="Description" optional>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this role or recognition represents"
            maxLength={160}
            className="min-h-16"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Icon">
            <Select value={icon} onChange={(e) => setIcon(e.target.value as BadgeIconKey)}>
              {BADGE_ICONS.map((k) => (
                <option key={k} value={k}>
                  {BADGE_ICON_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Accent">
            <Select value={tone} onChange={(e) => setTone(e.target.value as BadgeToneKey)}>
              {BADGE_TONES.map((t) => (
                <option key={t} value={t}>
                  {BADGE_TONE_LABELS[t]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Display priority" hint="Lower numbers appear first (e.g. President = 10).">
          <Input type="number" min={0} max={999} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function AssignMemberModal({ badge }: { badge: BadgeWithHolders }) {
  const { exec, pending } = useAdminAction();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Candidate[]>([]);
  const [picked, setPicked] = React.useState<Candidate | null>(null);
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (!open || q.trim().length < 2) {
      setResults([]);
      return;
    }
    const existing = new Set(badge.holders.map((h) => h.userId));
    const t = setTimeout(async () => {
      const r = await searchActiveMembersAction(q.trim());
      if (r.ok) setResults(r.data.filter((c) => !existing.has(c.userId)));
    }, 220);
    return () => clearTimeout(t);
  }, [q, open, badge.holders]);

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setPicked(null);
          setQ("");
          setNote("");
        }
      }}
      title={`Assign "${badge.name}"`}
      description="Choose an active club member to hold this badge."
      trigger={
        <Button size="sm" variant="outline">
          <UserPlus /> Assign
        </Button>
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!picked}
            loading={pending === `assign:${badge.id}`}
            onClick={async () => {
              if (!picked) return;
              const r = await exec(`assign:${badge.id}`, () => assignBadgeAction(picked.userId, badge.id, note.trim()), {
                success: `${picked.name} assigned ${badge.name}`,
              });
              if (r.ok) setOpen(false);
            }}
          >
            Assign badge
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {picked ? (
          <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-3">
            <Avatar name={picked.name} src={picked.image} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{picked.name}</p>
              <p className="truncate text-xs text-ink-3">{picked.email}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>
              Change
            </Button>
          </div>
        ) : (
          <>
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search active members by name, email or roll no" className="pl-10" />
            </label>
            <ul className="max-h-56 space-y-1 overflow-y-auto">
              {results.map((c) => (
                <li key={c.userId}>
                  <button
                    type="button"
                    onClick={() => setPicked(c)}
                    className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-surface-2"
                  >
                    <Avatar name={c.name} src={c.image} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-sm font-medium">
                        {c.name} <BatchBadge value={batchBadge(c.entryYear)} />
                      </span>
                      <span className="block truncate text-xs text-ink-3">{c.email}</span>
                    </span>
                  </button>
                </li>
              ))}
              {q.trim().length >= 2 && results.length === 0 ? <li className="p-2 text-sm text-ink-3">No matching active members.</li> : null}
            </ul>
          </>
        )}
        <Field label="Tenure or note" optional hint="Shown next to the badge, e.g. 2026–27.">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="2026–27" maxLength={60} />
        </Field>
      </div>
    </Modal>
  );
}

export function BadgesManager({ badges, canManage }: { badges: BadgeWithHolders[]; canManage: boolean }) {
  const { exec, pending } = useAdminAction();

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5">
        <div>
          <h2 className="text-lg font-semibold">Club badges &amp; office bearers</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Assign executive positions like President, General Secretary, Joint Secretary, or create custom badges.
          </p>
        </div>
        {canManage ? (
          <BadgeFormModal
            mode="create"
            trigger={
              <Button size="sm" data-sound="strum">
                <Plus /> New badge
              </Button>
            }
          />
        ) : null}
      </div>

      {badges.length === 0 ? (
        <p className="p-6 text-sm text-ink-3">No club badges created yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {badges.map((b) => (
            <li key={b.id} className={cn("p-4 sm:p-5", !b.isActive && "opacity-60")}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <ClubBadgePill name={b.name} icon={b.icon} tone={b.tone} size="md" />
                    {!b.isActive ? <span className="text-xs text-ink-3">Archived</span> : null}
                  </div>
                  {b.description ? <p className="mt-1.5 text-xs text-ink-3">{b.description}</p> : null}
                </div>

                {canManage ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <AssignMemberModal badge={b} />
                    <BadgeFormModal
                      mode="edit"
                      initial={b}
                      trigger={
                        <Button size="icon-sm" variant="ghost" aria-label={`Edit ${b.name}`}>
                          <Pencil />
                        </Button>
                      }
                    />
                    <ConfirmDialog
                      title={`Delete "${b.name}"?`}
                      description="This removes the badge from everyone who currently holds it."
                      confirmLabel="Delete badge"
                      tone="danger"
                      onConfirm={async () => (await exec(`del:${b.id}`, () => deleteBadgeAction(b.id))).ok}
                      trigger={
                        <Button size="icon-sm" variant="ghost" className="text-ink-3 hover:text-danger" aria-label={`Delete ${b.name}`}>
                          <Trash2 />
                        </Button>
                      }
                    />
                  </div>
                ) : null}
              </div>

              {b.holders.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {b.holders.map((h) => (
                    <div
                      key={h.userId}
                      className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-2/70 py-1 pl-1.5 pr-2 text-xs"
                    >
                      <Link href={`/admin/members/${h.userId}`} className="flex items-center gap-1.5 font-medium hover:underline">
                        <Avatar name={h.name} src={h.image} size="xs" />
                        <span>{h.name}</span>
                        <BatchBadge value={batchBadge(h.entryYear)} />
                      </Link>
                      {h.note ? <span className="text-ink-3">· {h.note}</span> : null}
                      {canManage ? (
                        <button
                          type="button"
                          disabled={pending !== null}
                          onClick={() =>
                            exec(`revoke:${b.id}:${h.userId}`, () => revokeBadgeAction(h.userId, b.id), {
                              success: `Removed ${b.name} from ${h.name}`,
                            })
                          }
                          aria-label={`Remove ${b.name} from ${h.name}`}
                          className="ml-0.5 rounded-full p-0.5 text-ink-3 transition-colors hover:bg-surface-3 hover:text-danger disabled:opacity-50"
                        >
                          <X className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2.5 flex items-center gap-1.5 text-xs text-ink-3">
                  <BadgeGlyph icon={b.icon} className="size-3 opacity-60" /> Unassigned
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
