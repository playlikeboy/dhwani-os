"use client";
import * as React from "react";
import Link from "next/link";
import { Crown, Lock, Search, Shield, ShieldCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Input, Select, Switch } from "@/components/ui/form";
import { Avatar, BatchBadge, Badge, Card } from "@/components/ui/primitives";
import { ROLE_LABEL, ROLE_RANK, type ClubRole } from "@/lib/permissions";
import { batchBadge, cn } from "@/lib/utils";
import { searchActiveMembersAction, setMemberRoleAction, setRolePermissionAction } from "@/server/actions/admin-members";
import { useAdminAction } from "./use-admin-action";

type AdminRow = { userId: string; name: string; email: string; image: string | null; role: ClubRole };

const ROLE_ICON: Record<ClubRole, React.ReactNode> = {
  super_admin: <Crown className="size-3.5" />,
  admin: <ShieldCheck className="size-3.5" />,
  moderator: <Shield className="size-3.5" />,
  member: null,
};

function grantable(viewer: ClubRole): ClubRole[] {
  if (viewer === "super_admin") return ["super_admin", "admin", "moderator", "member"];
  return (["moderator", "member"] as ClubRole[]).filter((r) => ROLE_RANK[r] < ROLE_RANK[viewer]);
}

export function AdminRoster({ admins, viewer }: { admins: AdminRow[]; viewer: { userId: string; role: ClubRole } }) {
  const { exec, pending } = useAdminAction();
  const options = grantable(viewer.role);
  return (
    <ul className="divide-y divide-line">
      {admins.map((a) => {
        const editable = a.userId !== viewer.userId && (viewer.role === "super_admin" || ROLE_RANK[viewer.role] > ROLE_RANK[a.role]);
        return (
          <li key={a.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <Link href={`/admin/members/${a.userId}`} className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={a.name} src={a.image} />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-medium">
                  <span className="truncate">{a.name}</span>
                  {a.userId === viewer.userId ? <Badge>You</Badge> : null}
                </span>
                <span className="block truncate text-xs text-ink-3">{a.email}</span>
              </span>
            </Link>
            <div className="flex items-center gap-2">
              <Badge tone={a.role === "super_admin" ? "solid" : a.role === "admin" ? "lime" : "sage"} className="gap-1">
                {ROLE_ICON[a.role]} {ROLE_LABEL[a.role]}
              </Badge>
              {editable ? (
                <Select
                  aria-label={`Change role for ${a.name}`}
                  value={a.role}
                  disabled={pending !== null}
                  className="h-9 w-40 text-sm"
                  onChange={(e) => {
                    const role = e.target.value as ClubRole;
                    void exec(`role:${a.userId}`, () => setMemberRoleAction(a.userId, role), {
                      success: role === "member" ? `${a.name} is now a member` : `${a.name} is now ${ROLE_LABEL[role]}`,
                    });
                  }}
                >
                  {(options.includes(a.role) ? options : [a.role, ...options]).map((r) => (
                    <option key={r} value={r}>
                      {r === "member" ? "Remove admin role" : ROLE_LABEL[r]}
                    </option>
                  ))}
                </Select>
              ) : (
                <Lock className="size-4 text-ink-3" aria-label="Locked" />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type Candidate = { userId: string; name: string; email: string; image: string | null; role: ClubRole; entryYear: number | null };

export function AddAdmin({ viewerRole }: { viewerRole: ClubRole }) {
  const { exec, pending } = useAdminAction();
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [results, setResults] = React.useState<Candidate[]>([]);
  const [picked, setPicked] = React.useState<Candidate | null>(null);
  const options: ClubRole[] = grantable(viewerRole).filter((r) => r !== "member");
  const [role, setRole] = React.useState<ClubRole>(options.includes("admin") ? "admin" : (options[0] ?? "moderator"));

  React.useEffect(() => {
    if (!open || q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await searchActiveMembersAction(q.trim());
      if (r.ok) setResults(r.data.filter((c) => c.role === "member" || ROLE_RANK[c.role] < ROLE_RANK[role]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, open, role]);

  if (options.length === 0) return null;
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setPicked(null);
          setQ("");
        }
      }}
      title="Add an admin"
      description={
        viewerRole === "super_admin"
          ? "Pick an active member and the role to grant."
          : "As an admin you can appoint moderators. Only super admins can create admins."
      }
      trigger={
        <Button data-sound="strum">
          <UserPlus /> Add admin
        </Button>
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={!picked}
            loading={pending === "grant"}
            onClick={async () => {
              if (!picked) return;
              const r = await exec("grant", () => setMemberRoleAction(picked.userId, role), {
                success: `${picked.name} is now ${ROLE_LABEL[role]}`,
              });
              if (r.ok) setOpen(false);
            }}
          >
            Grant {ROLE_LABEL[role]}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Role">
          {(["moderator", "admin", "super_admin"] as ClubRole[]).map((r) => {
            const allowed = (options as ClubRole[]).includes(r);
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                disabled={!allowed}
                onClick={() => setRole(r)}
                title={allowed ? undefined : "Only super admins can grant this role"}
                className={cn(
                  "flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-xs font-medium transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-40",
                  role === r ? "border-transparent bg-lime text-lime-ink" : "border-line text-ink-2",
                )}
              >
                {ROLE_ICON[r]}
                {ROLE_LABEL[r]}
                {!allowed ? <Lock className="size-3" /> : null}
              </button>
            );
          })}
        </div>
        {picked ? (
          <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
            <Avatar name={picked.name} src={picked.image} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{picked.name}</span>
              <span className="block truncate text-xs text-ink-3">{picked.email}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>
              Change
            </Button>
          </div>
        ) : (
          <>
            <label className="relative block">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or roll no" className="pl-10" />
            </label>
            <ul className="max-h-64 space-y-1 overflow-y-auto">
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
                    {c.role !== "member" ? <Badge>{ROLE_LABEL[c.role]}</Badge> : null}
                  </button>
                </li>
              ))}
              {q.trim().length >= 2 && results.length === 0 ? <li className="p-2 text-sm text-ink-3">No active members match.</li> : null}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

export function PermissionMatrix({
  permissions,
  roles,
  editable,
}: {
  permissions: Array<{ key: string; description: string }>;
  roles: Record<ClubRole, string[]>;
  editable: boolean;
}) {
  const { exec, pending } = useAdminAction();
  const cols: ClubRole[] = ["super_admin", "admin", "moderator", "member"];
  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-5">
        <div>
          <p className="label-mono">// role matrix</p>
          <h2 className="text-lg font-semibold">What each role can do</h2>
          {!editable ? <p className="mt-1 text-xs text-ink-3">Read-only — only super admins can edit the matrix.</p> : null}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead className="border-y border-line bg-surface-2/50">
            <tr>
              <th className="px-4 py-2.5 text-left font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-3">Permission</th>
              {cols.map((c) => (
                <th key={c} className="px-3 py-2.5 text-center font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-3">
                  {ROLE_LABEL[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {permissions.map((p) => (
              <tr key={p.key}>
                <td className="px-4 py-2.5">
                  <p className="font-mono text-xs">{p.key}</p>
                  <p className="text-xs text-ink-3">{p.description}</p>
                </td>
                {cols.map((c) => {
                  const on = roles[c].includes(p.key);
                  return (
                    <td key={c} className="px-3 py-2.5 text-center">
                      <span className="inline-flex">
                        <Switch
                          aria-label={`${p.key} for ${ROLE_LABEL[c]}`}
                          checked={on}
                          disabled={!editable || c === "super_admin" || pending !== null}
                          onCheckedChange={(v) =>
                            exec(`${c}:${p.key}`, () => setRolePermissionAction(c, p.key, v), { sound: "toggle", success: "Matrix updated" })
                          }
                        />
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
