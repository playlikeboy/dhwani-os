"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Check, Crown, Plus, Save, Shield, ShieldOff, Trash2, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Segmented, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { Avatar, Badge, EmptyState } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import { GENRES, MUSICAL_ROLES, ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import {
  cancelInvitationAction,
  changeMemberRoleAction,
  decideJoinRequestAction,
  disbandBandAction,
  inviteMemberAction,
  removeMemberAction,
  searchInvitableAction,
  setOpenPositionsAction,
  transferLeadershipAction,
  updateBandAction,
} from "@/server/actions/bands";
import type { BandProfile } from "@/server/services/bands";
import { ACCENTS, BAND_ROLE_LABEL } from "./labels";
import { MemberSearch, type MemberHit } from "./member-search";
import { useBandAction } from "./use-action";

type Tab = "info" | "positions" | "requests" | "members" | "danger";

export function ManagePanel({ band }: { band: BandProfile }) {
  const v = band.viewer;
  const pendingCount = band.pendingRequests.length + band.pendingInvitations.length;
  const tabs: Array<{ value: Tab; label: React.ReactNode }> = [
    { value: "requests", label: <>Requests{pendingCount ? <span className="ml-1 text-coral">{pendingCount}</span> : null}</> },
    { value: "members", label: "Members" },
    { value: "positions", label: "Open roles" },
    { value: "info", label: "Edit info" },
  ];
  if (v.canDisband) tabs.push({ value: "danger", label: "Danger" });
  const [tab, setTab] = React.useState<Tab>("requests");
  return (
    <section className="card overflow-hidden" aria-labelledby="manage-title">
      <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-center gap-2">
          <Shield className="size-4 text-lime-text" />
          <h2 id="manage-title" className="font-semibold">
            Band controls
          </h2>
          {v.canAdmin && !v.role ? <Badge tone="coral">Admin</Badge> : null}
        </div>
        <div className="-mx-4 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0">
          <Segmented options={tabs} value={tab} onChange={setTab} aria-label="Band controls" />
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.18 }}
          className="p-4 sm:p-5"
        >
          {tab === "info" ? <EditInfo band={band} /> : null}
          {tab === "positions" ? <EditPositions band={band} /> : null}
          {tab === "requests" ? <Requests band={band} /> : null}
          {tab === "members" ? <Members band={band} /> : null}
          {tab === "danger" ? <Danger band={band} /> : null}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

function EditInfo({ band }: { band: BandProfile }) {
  const { exec, pending } = useBandAction();
  const [f, setF] = React.useState({
    tagline: band.tagline ?? "",
    description: band.description,
    primaryGenre: band.primaryGenre,
    secondaryGenres: band.secondaryGenres,
    rehearsalInfo: band.rehearsalInfo ?? "",
    logoUrl: band.logoUrl ?? "",
    accentColor: band.accentColor,
    instagramUrl: band.instagramUrl ?? "",
    youtubeUrl: band.youtubeUrl ?? "",
    spotifyUrl: band.spotifyUrl ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, val: (typeof f)[K]) => setF((s) => ({ ...s, [k]: val }));
  const genres = Array.from(new Set([...GENRES, band.primaryGenre]));
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        void exec("save", () => updateBandAction(band.id, f), { success: "Band updated" });
      }}
    >
      <Field label="Tagline" optional className="sm:col-span-2">
        <Input value={f.tagline} onChange={(e) => set("tagline", e.target.value)} maxLength={120} />
      </Field>
      <Field label="Description" className="sm:col-span-2">
        <Textarea value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={1200} />
      </Field>
      <Field label="Primary genre">
        <Select value={f.primaryGenre} onChange={(e) => set("primaryGenre", e.target.value)}>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Sleeve colour">
        <div className="flex flex-wrap gap-2 pt-1">
          {Array.from(new Set([...ACCENTS, band.accentColor])).map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={f.accentColor === c}
              onClick={() => set("accentColor", c)}
              className={cn("size-8 rounded-full ring-offset-2 ring-offset-surface", f.accentColor === c && "ring-2 ring-ink")}
              style={{ background: c }}
            />
          ))}
        </div>
      </Field>
      <Field label="Also plays" optional className="sm:col-span-2">
        <ChipGroup
          options={GENRES.filter((g) => g !== f.primaryGenre)}
          value={f.secondaryGenres}
          onChange={(val) => set("secondaryGenres", val)}
          max={6}
          aria-label="Secondary genres"
        />
      </Field>
      <Field label="Rehearsal info" optional hint="e.g. Saturdays 4–7pm, sometimes late Fridays" className="sm:col-span-2">
        <Textarea value={f.rehearsalInfo} onChange={(e) => set("rehearsalInfo", e.target.value)} maxLength={400} className="min-h-16" />
      </Field>
      <Field label="Logo URL" optional>
        <Input value={f.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} type="url" placeholder="https://…" />
      </Field>
      <Field label="Instagram" optional>
        <Input value={f.instagramUrl} onChange={(e) => set("instagramUrl", e.target.value)} type="url" placeholder="https://instagram.com/…" />
      </Field>
      <Field label="YouTube" optional>
        <Input value={f.youtubeUrl} onChange={(e) => set("youtubeUrl", e.target.value)} type="url" placeholder="https://youtube.com/…" />
      </Field>
      <Field label="Spotify" optional>
        <Input value={f.spotifyUrl} onChange={(e) => set("spotifyUrl", e.target.value)} type="url" placeholder="https://open.spotify.com/…" />
      </Field>
      <div className="sm:col-span-2">
        <Button type="submit" loading={pending === "save"} data-sound="off">
          <Save /> Save changes
        </Button>
      </div>
    </form>
  );
}

function EditPositions({ band }: { band: BandProfile }) {
  const { exec, pending } = useBandAction();
  const [list, setList] = React.useState<Array<{ role: MusicalRole; note: string }>>(
    band.openPositions.map((p) => ({ role: p.role, note: p.note ?? "" })),
  );
  const used = list.map((p) => p.role);
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-2">Roles you’re recruiting for show up on discovery and in “Find your bandmates”.</p>
      {list.length === 0 ? <p className="rounded-2xl bg-surface-2 p-4 text-sm text-ink-3">Not recruiting right now.</p> : null}
      <ul className="space-y-2">
        {list.map((p, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr_auto] items-center gap-2 rounded-2xl bg-surface-2 p-2.5 sm:grid-cols-[auto_12rem_1fr_auto]">
            <RoleIcon role={p.role} className="size-6 text-coral" />
            <Select
              value={p.role}
              aria-label="Role"
              onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, role: e.target.value as MusicalRole } : x)))}
            >
              {MUSICAL_ROLES.map((r) => (
                <option key={r} value={r} disabled={r !== p.role && used.includes(r)}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
            <Input
              value={p.note}
              placeholder="Note (optional)"
              maxLength={160}
              className="col-span-3 sm:col-span-1"
              onChange={(e) => setList((l) => l.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove"
              className="col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto"
              onClick={() => setList((l) => l.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={used.length >= MUSICAL_ROLES.length}
          onClick={() => {
            const next = MUSICAL_ROLES.find((r) => !used.includes(r));
            if (next) setList((l) => [...l, { role: next, note: "" }]);
          }}
        >
          <Plus /> Add role
        </Button>
        <Button
          loading={pending === "pos"}
          data-sound="off"
          onClick={() => exec("pos", () => setOpenPositionsAction(band.id, list), { success: "Open roles saved" })}
        >
          <Save /> Save roles
        </Button>
      </div>
    </div>
  );
}

function Requests({ band }: { band: BandProfile }) {
  const { exec, pending } = useBandAction();
  const [role, setRole] = React.useState<string>("");
  const search = React.useCallback((q: string) => searchInvitableAction(band.id, q), [band.id]);
  const invite = (m: MemberHit) =>
    exec(`inv-${m.userId}`, () => inviteMemberAction(band.id, { inviteeId: m.userId, role: role || null }), {
      success: (d) => (d.outcome === "joined" ? `${m.displayName} joined the band 🎉` : `Invitation sent to ${m.displayName}`),
    });
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <p className="label-mono">// join requests</p>
        {band.pendingRequests.length === 0 ? (
          <p className="rounded-2xl bg-surface-2 p-4 text-sm text-ink-3">No one is knocking right now.</p>
        ) : (
          <ul className="space-y-2">
            {band.pendingRequests.map((r) => (
              <li key={r.id} className="rounded-2xl bg-surface-2 p-3">
                <div className="flex items-center gap-3">
                  <Avatar name={r.displayName} src={r.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="truncate font-medium">{r.displayName}</p>
                    <p className="text-xs text-ink-3">
                      {r.desiredRole ?? r.primaryRole ? ROLE_LABELS[(r.desiredRole ?? r.primaryRole)!] : "Any role"} ·{" "}
                      {relativeTime(new Date(r.createdAt))}
                    </p>
                  </div>
                </div>
                {r.message ? <p className="mt-2 text-sm text-ink-2">“{r.message}”</p> : null}
                <div className="mt-3 flex gap-2">
                  <Button
                    size="sm"
                    loading={pending === `a-${r.id}`}
                    data-sound="off"
                    onClick={() =>
                      exec(`a-${r.id}`, () => decideJoinRequestAction(r.id, "accept"), { success: `${r.displayName} is in 🎉` })
                    }
                  >
                    <Check /> Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={pending === `r-${r.id}`}
                    onClick={() =>
                      exec(`r-${r.id}`, () => decideJoinRequestAction(r.id, "reject"), { success: "Request declined", sound: "close" })
                    }
                  >
                    <X /> Decline
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-3">
        <p className="label-mono">// invite a musician</p>
        <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Invite as">
          <option value="">Invite for any role</option>
          {MUSICAL_ROLES.map((r) => (
            <option key={r} value={r}>
              Invite as {ROLE_LABELS[r].toLowerCase()}
            </option>
          ))}
        </Select>
        <MemberSearch search={search} onPick={(m) => void invite(m)} label="Invite a member" placeholder="Search members to invite…" />
        {band.pendingInvitations.length > 0 ? (
          <ul className="space-y-2 pt-1">
            {band.pendingInvitations.map((i) => (
              <li key={i.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong p-2.5">
                <Avatar name={i.displayName} src={i.avatarUrl} size="sm" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{i.displayName}</p>
                  <p className="text-xs text-ink-3">
                    Invited{i.role ? ` as ${ROLE_LABELS[i.role].toLowerCase()}` : ""} · {relativeTime(new Date(i.createdAt))}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={pending === `c-${i.id}`}
                  onClick={() => exec(`c-${i.id}`, () => cancelInvitationAction(i.id), { sound: "close" })}
                >
                  Cancel
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function Members({ band }: { band: BandProfile }) {
  const { exec, pending } = useBandAction();
  const v = band.viewer;
  const isLeader = v.isLeader || v.canAdmin;
  return (
    <ul className="divide-y divide-line">
      {band.members.map((m) => {
        const canRemove =
          (v.isLeader && m.role !== "leader") || (v.role === "co_leader" && m.role === "member") || (v.canAdmin && m.role !== "leader");
        return (
          <li key={m.userId} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={m.displayName} src={m.avatarUrl} />
              <div className="min-w-0">
                <p className="truncate font-medium">{m.displayName}</p>
                <p className="flex items-center gap-1.5 text-xs text-ink-3">
                  {m.role === "leader" ? <Crown className="size-3 text-lime-text" /> : null}
                  {BAND_ROLE_LABEL[m.role]}
                  {m.instrument ?? m.primaryRole ? <> · {ROLE_LABELS[(m.instrument ?? m.primaryRole)!]}</> : null}
                </p>
              </div>
            </div>
            {m.role !== "leader" ? (
              <div className="flex flex-wrap gap-1.5">
                {isLeader ? (
                  m.role === "member" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={pending === `p-${m.userId}`}
                      onClick={() =>
                        exec(`p-${m.userId}`, () => changeMemberRoleAction(band.id, m.userId, "co_leader"), {
                          success: `${m.displayName} is now co-leader`,
                        })
                      }
                    >
                      <Shield /> Co-leader
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={pending === `d-${m.userId}`}
                      onClick={() =>
                        exec(`d-${m.userId}`, () => changeMemberRoleAction(band.id, m.userId, "member"), {
                          success: `${m.displayName} is now a member`,
                        })
                      }
                    >
                      <ShieldOff /> Make member
                    </Button>
                  )
                ) : null}
                {v.isLeader ? (
                  <ConfirmDialog
                    title={`Hand leadership to ${m.displayName}?`}
                    description="They become the band leader. You stay in the band as co-leader."
                    confirmLabel="Transfer leadership"
                    tone="coral"
                    trigger={
                      <Button size="sm" variant="outline">
                        <Crown /> Make leader
                      </Button>
                    }
                    onConfirm={async () =>
                      Boolean(
                        await exec("t", () => transferLeadershipAction(band.id, m.userId), {
                          success: `${m.displayName} now leads ${band.name}`,
                        }),
                      )
                    }
                  />
                ) : null}
                {canRemove ? (
                  <ConfirmDialog
                    title={`Remove ${m.displayName}?`}
                    description="Their past sessions stay in the band history. They can request to rejoin later."
                    confirmLabel="Remove"
                    tone="danger"
                    trigger={
                      <Button size="sm" variant="danger">
                        <UserMinus /> Remove
                      </Button>
                    }
                    onConfirm={async () =>
                      Boolean(await exec("rm", () => removeMemberAction(band.id, m.userId), { sound: "close" }))
                    }
                  />
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Danger({ band }: { band: BandProfile }) {
  const router = useRouter();
  const { exec } = useBandAction();
  return (
    <EmptyState
      className="py-6"
      title="Disband the band"
      description="The band is archived: memberships end, but every past session, booking and the full history are kept. This can’t be undone from here."
      action={
        <ConfirmDialog
          title={`Disband ${band.name}?`}
          description="Everyone in the band is notified. Past sessions and bookings stay on record."
          confirmLabel="Disband band"
          tone="danger"
          trigger={
            <Button variant="danger">
              <Trash2 /> Disband band
            </Button>
          }
          onConfirm={async () => {
            const ok = await exec("disband", () => disbandBandAction(band.id), { sound: "close", refresh: false });
            if (ok !== undefined) router.push("/bands");
            return ok !== undefined;
          }}
        />
      }
    />
  );
}
