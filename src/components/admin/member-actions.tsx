"use client";
import * as React from "react";
import { Award, Ban, Check, DoorClosed, DoorOpen, Plus, ShieldAlert, ShieldOff, TriangleAlert, UserMinus, UserPlus, X } from "lucide-react";
import Link from "next/link";
import { ClubBadgePill } from "@/components/badges/club-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Badge, Card } from "@/components/ui/primitives";
import { ALL_PERMISSIONS, PERMISSIONS, ROLE_LABEL, ROLE_RANK, type ClubRole, type Permission } from "@/lib/permissions";
import { formatDayLong } from "@/lib/time";
import { cn } from "@/lib/utils";
import { assignBadgeAction, revokeBadgeAction } from "@/server/actions/badges";
import type { ClubBadge, MemberBadge } from "@/server/services/badges";
import {
  approveMemberAction,
  liftSuspensionAction,
  reinstateMemberAction,
  rejectMemberAction,
  removeMemberAction,
  restoreRoomAccessAction,
  revokeRoomAccessAction,
  setMemberPermissionAction,
  setMemberRoleAction,
  suspendMemberAction,
  warnMemberAction,
} from "@/server/actions/admin-members";
import { useAdminAction } from "./use-admin-action";

type Restriction = { id: string; reason: string; endsAt: Date | null } | null;

export type MemberActionsProps = {
  userId: string;
  name: string;
  state: string;
  role: ClubRole;
  suspension: Restriction;
  roomBan: Restriction;
  canActOn: boolean;
  viewer: { role: ClubRole; permissions: Permission[] };
  overrides: Array<{ permission: string; granted: boolean }>;
  effective: string[];
  badges: MemberBadge[];
  allBadges: ClubBadge[];
};

const DURATIONS = [
  { v: "1", l: "1 day" },
  { v: "3", l: "3 days" },
  { v: "7", l: "1 week" },
  { v: "14", l: "2 weeks" },
  { v: "30", l: "30 days" },
  { v: "90", l: "90 days" },
  { v: "", l: "Indefinitely" },
];

function RestrictDialog({
  trigger,
  title,
  description,
  confirmLabel,
  onSubmit,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onSubmit: (v: { reason: string; days?: number }) => Promise<boolean>;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [days, setDays] = React.useState("14");
  const [busy, setBusy] = React.useState(false);
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              const ok = await onSubmit({ reason: reason.trim(), days: days ? Number(days) : undefined });
              setBusy(false);
              if (ok) {
                setOpen(false);
                setReason("");
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Duration">
          <Select value={days} onChange={(e) => setDays(e.target.value)}>
            {DURATIONS.map((d) => (
              <option key={d.l} value={d.v}>
                {d.l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Reason" hint="Shown to the member and recorded in the audit log.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. Two no-shows this week" />
        </Field>
      </div>
    </Modal>
  );
}

function ActionCard({
  icon,
  title,
  body,
  status,
  tone = "neutral",
  children,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  status?: React.ReactNode;
  tone?: "neutral" | "danger";
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col p-5", tone === "danger" && "border-danger/30")}>
      <div className="flex items-start gap-3">
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone === "danger" ? "bg-danger/12 text-danger" : "bg-surface-2 text-ink")}>
          {icon}
        </span>
        <div className="min-w-0">
          <h3 className="font-semibold">{title}</h3>
          <p className="text-xs text-ink-3">{body}</p>
        </div>
      </div>
      {status ? <div className="mt-3 rounded-xl bg-surface-2 p-3 text-sm">{status}</div> : null}
      <div className="mt-4 flex flex-wrap gap-2">{children}</div>
    </Card>
  );
}

const until = (r: NonNullable<Restriction>) => (r.endsAt ? `until ${formatDayLong(r.endsAt)}` : "indefinitely");

export function MemberActions(p: MemberActionsProps) {
  const { exec, pending } = useAdminAction();
  const has = (perm: Permission) => p.viewer.role === "super_admin" || p.viewer.permissions.includes(perm);
  const locked = !p.canActOn;
  const isActiveish = p.state === "active" || p.state === "suspended";

  return (
    <div className="space-y-4">
      {locked ? (
        <p className="flex items-center gap-2 rounded-2xl border border-amber/40 bg-amber/10 p-3 text-sm text-amber">
          <TriangleAlert className="size-4 shrink-0" />
          You can’t moderate this account — it’s you, or their role is equal to or above yours.
        </p>
      ) : null}

      {p.state === "pending" && has("members.approve") ? (
        <Card className="flex flex-col gap-3 border-amber/40 p-5 sm:flex-row sm:items-center">
          <div className="flex-1">
            <h3 className="font-semibold">Waiting for approval</h3>
            <p className="text-sm text-ink-3">Check the roll number and branch before letting them in.</p>
          </div>
          <Button
            size="lg"
            loading={pending === "approve"}
            disabled={locked}
            onClick={() => exec("approve", () => approveMemberAction(p.userId), { success: `${p.name} approved` })}
          >
            <Check /> Approve
          </Button>
          <ConfirmDialog
            title={`Reject ${p.name}?`}
            confirmLabel="Reject"
            tone="danger"
            reason={{ label: "Reason", required: true }}
            onConfirm={async (reason) => (await exec("reject", () => rejectMemberAction(p.userId, reason))).ok}
            trigger={
              <Button variant="danger" size="lg" disabled={locked}>
                <X /> Reject
              </Button>
            }
          />
        </Card>
      ) : null}
      {p.state === "rejected" && has("members.approve") ? (
        <Card className="flex items-center gap-3 p-5">
          <p className="flex-1 text-sm text-ink-2">Application was rejected. Changed your mind?</p>
          <Button loading={pending === "approve"} onClick={() => exec("approve", () => approveMemberAction(p.userId))}>
            <Check /> Approve now
          </Button>
        </Card>
      ) : null}

      {isActiveish ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <ActionCard
            icon={<DoorClosed className="size-5" />}
            title="Room access"
            body="Only blocks booking the music room. Everything else keeps working."
            status={
              p.roomBan ? (
                <>
                  <Badge tone="coral">Revoked {until(p.roomBan)}</Badge>
                  <p className="mt-1.5 text-ink-2">{p.roomBan.reason}</p>
                </>
              ) : (
                <span className="text-ink-3">Can book the room.</span>
              )
            }
          >
            {p.roomBan ? (
              <ConfirmDialog
                title="Restore room access?"
                confirmLabel="Restore access"
                reason={{ label: "Note (optional)" }}
                onConfirm={async (r) => (await exec("restore", () => restoreRoomAccessAction(p.userId, r))).ok}
                trigger={
                  <Button variant="outline" disabled={locked || !has("members.moderate")}>
                    <DoorOpen /> Restore access
                  </Button>
                }
              />
            ) : (
              <RestrictDialog
                title="Revoke room access"
                description={`${p.name} won’t be able to book the music room. Their future bookings in that window are cancelled.`}
                confirmLabel="Revoke access"
                onSubmit={async (v) => (await exec("revoke", () => revokeRoomAccessAction(p.userId, v))).ok}
                trigger={
                  <Button variant="outline" disabled={locked || !has("members.moderate")}>
                    <DoorClosed /> Revoke access
                  </Button>
                }
              />
            )}
          </ActionCard>

          <ActionCard
            icon={<ShieldAlert className="size-5" />}
            title="Membership"
            body="Suspension locks them out of the whole app until it ends."
            status={
              p.suspension ? (
                <>
                  <Badge tone="danger">Suspended {until(p.suspension)}</Badge>
                  <p className="mt-1.5 text-ink-2">{p.suspension.reason}</p>
                </>
              ) : (
                <span className="text-ink-3">In good standing.</span>
              )
            }
          >
            {p.suspension ? (
              <ConfirmDialog
                title="Lift suspension?"
                confirmLabel="Lift suspension"
                reason={{ label: "Note (optional)" }}
                onConfirm={async (r) => (await exec("lift", () => liftSuspensionAction(p.userId, r))).ok}
                trigger={
                  <Button variant="outline" disabled={locked || !has("members.moderate")}>
                    <ShieldOff /> Lift suspension
                  </Button>
                }
              />
            ) : (
              <RestrictDialog
                title="Suspend membership"
                description={`${p.name} loses access to Dhwani OS immediately.`}
                confirmLabel="Suspend"
                onSubmit={async (v) => (await exec("suspend", () => suspendMemberAction(p.userId, v))).ok}
                trigger={
                  <Button variant="outline" disabled={locked || !has("members.moderate")}>
                    <Ban /> Suspend
                  </Button>
                }
              />
            )}
            <ConfirmDialog
              title={`Warn ${p.name}`}
              description="A recorded warning — no access changes."
              confirmLabel="Send warning"
              tone="coral"
              reason={{ label: "Warning", required: true }}
              onConfirm={async (r) => (await exec("warn", () => warnMemberAction(p.userId, r))).ok}
              trigger={
                <Button variant="ghost" disabled={locked || !has("members.moderate")}>
                  <TriangleAlert /> Warn
                </Button>
              }
            />
          </ActionCard>

          <ActionCard
            icon={<UserMinus className="size-5" />}
            title="Remove from club"
            body="Ends membership. History is kept; future bookings are cancelled."
            tone="danger"
          >
            <ConfirmDialog
              title={`Remove ${p.name} from Dhwani?`}
              description="They lose access, leave their bands, and their future bookings are cancelled. You can reinstate them later."
              confirmLabel="Remove member"
              tone="danger"
              reason={{ label: "Reason", required: true }}
              onConfirm={async (r) => (await exec("remove", () => removeMemberAction(p.userId, r))).ok}
              trigger={
                <Button variant="danger" disabled={locked || !has("members.remove")}>
                  <UserMinus /> Remove
                </Button>
              }
            />
          </ActionCard>
        </div>
      ) : null}

      {p.state === "removed" ? (
        <Card className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
          <p className="flex-1 text-sm text-ink-2">Removed from the club. Reinstating makes them an active member again (role resets to member).</p>
          <ConfirmDialog
            title={`Reinstate ${p.name}?`}
            confirmLabel="Reinstate"
            reason={{ label: "Note (optional)" }}
            onConfirm={async (r) => (await exec("reinstate", () => reinstateMemberAction(p.userId, r))).ok}
            trigger={
              <Button disabled={locked || !has("members.remove")}>
                <UserPlus /> Reinstate
              </Button>
            }
          />
        </Card>
      ) : null}

      {p.state === "active" && has("badges.manage") ? (
        <MemberBadgesCard userId={p.userId} name={p.name} badges={p.badges} allBadges={p.allBadges} />
      ) : null}

      {p.state === "active" && has("roles.manage") ? <RoleAndPermissions {...p} /> : null}
    </div>
  );
}

function MemberBadgesCard({
  userId,
  name,
  badges,
  allBadges,
}: {
  userId: string;
  name: string;
  badges: MemberBadge[];
  allBadges: ClubBadge[];
}) {
  const { exec, pending } = useAdminAction();
  const heldIds = new Set(badges.map((b) => b.id));
  const available = allBadges.filter((b) => !heldIds.has(b.id));
  const [badgeId, setBadgeId] = React.useState(available[0]?.id ?? "");
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (!available.some((b) => b.id === badgeId)) setBadgeId(available[0]?.id ?? "");
  }, [available, badgeId]);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <Award className="size-4 text-lime-text" /> Club badges &amp; titles
          </h3>
          <p className="mt-0.5 text-xs text-ink-3">Office-bearer roles and special badges shown on {name}’s profile.</p>
        </div>
        <Link href="/admin/roles" className="text-xs font-medium text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
          Manage all badges
        </Link>
      </div>

      {badges.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {badges.map((b) => (
            <div key={b.id} className="inline-flex items-center gap-1 rounded-full bg-surface-2/60 pr-1.5">
              <ClubBadgePill name={b.name} icon={b.icon} tone={b.tone} note={b.note} size="md" />
              <button
                type="button"
                disabled={pending !== null}
                onClick={() =>
                  exec(`revoke-badge:${b.id}`, () => revokeBadgeAction(userId, b.id), {
                    success: `Removed ${b.name}`,
                  })
                }
                aria-label={`Remove ${b.name}`}
                className="rounded-full p-1 text-ink-3 transition-colors hover:bg-surface-3 hover:text-danger disabled:opacity-50"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-3">No badges assigned yet.</p>
      )}

      {available.length > 0 ? (
        <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-end">
          <Field label="Badge" className="flex-1">
            <Select value={badgeId} onChange={(e) => setBadgeId(e.target.value)}>
              {available.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tenure / note" optional className="sm:w-44">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2026–27" maxLength={60} />
          </Field>
          <Button
            disabled={!badgeId}
            loading={pending === "assign-badge"}
            onClick={async () => {
              const chosen = available.find((b) => b.id === badgeId);
              const r = await exec("assign-badge", () => assignBadgeAction(userId, badgeId, note.trim()), {
                success: `${chosen?.name ?? "Badge"} assigned to ${name}`,
              });
              if (r.ok) setNote("");
            }}
          >
            <Plus /> Assign badge
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function grantableRoles(viewer: ClubRole, target: ClubRole): ClubRole[] {
  if (viewer === "super_admin") return ["member", "moderator", "admin", "super_admin"];
  if (ROLE_RANK[viewer] <= ROLE_RANK[target]) return [];
  return (["member", "moderator"] as ClubRole[]).filter((r) => ROLE_RANK[r] < ROLE_RANK[viewer]);
}

function RoleAndPermissions(p: MemberActionsProps) {
  const { exec, pending } = useAdminAction();
  const options = grantableRoles(p.viewer.role, p.role);
  const [role, setRole] = React.useState<ClubRole>(p.role);
  const override = new Map(p.overrides.map((o) => [o.permission, o.granted]));
  const effective = new Set(p.effective);
  const locked = !p.canActOn || p.role === "super_admin";
  return (
    <Card className="p-5">
      <p className="label-mono">Access control</p>
      <h3 className="mt-1 text-lg font-semibold">Role & permissions</h3>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Club role" className="flex-1" hint={options.length ? undefined : "You can’t change this person’s role."}>
          <Select value={role} onChange={(e) => setRole(e.target.value as ClubRole)} disabled={!p.canActOn || options.length === 0}>
            {(options.includes(p.role) ? options : [p.role, ...options]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          disabled={role === p.role || !p.canActOn}
          loading={pending === "role"}
          onClick={() => exec("role", () => setMemberRoleAction(p.userId, role), { success: `${p.name} is now ${ROLE_LABEL[role]}` })}
        >
          Save role
        </Button>
      </div>
      {p.viewer.role !== "super_admin" ? (
        <p className="mt-2 text-xs text-ink-3">Only super admins can grant or revoke Admin and Super Admin.</p>
      ) : null}

      <div className="mt-6">
        <p className="mb-2 text-sm font-medium">Fine-grained overrides</p>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {ALL_PERMISSIONS.map((perm) => {
            const o = override.get(perm);
            const mode = o === undefined ? "inherit" : o ? "grant" : "revoke";
            return (
              <li key={perm} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-mono text-xs">
                    {perm}
                    {effective.has(perm) ? <Badge tone="lime">on</Badge> : <Badge>off</Badge>}
                  </p>
                  <p className="text-xs text-ink-3">{PERMISSIONS[perm]}</p>
                </div>
                <div className="inline-flex rounded-full bg-surface-2 p-1" role="radiogroup" aria-label={perm}>
                  {(["inherit", "grant", "revoke"] as const).map((m) => (
                    <button
                      key={m}
                      role="radio"
                      aria-checked={mode === m}
                      disabled={locked || pending !== null}
                      onClick={() =>
                        mode !== m && exec(`perm:${perm}`, () => setMemberPermissionAction(p.userId, perm, m), { sound: "toggle", success: "Permission updated" })
                      }
                      className={cn(
                        "h-7 rounded-full px-3 text-xs font-medium capitalize transition-all disabled:opacity-50",
                        mode === m ? (m === "grant" ? "bg-lime text-lime-ink" : m === "revoke" ? "bg-danger text-white" : "bg-surface text-ink shadow-sm") : "text-ink-3",
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
