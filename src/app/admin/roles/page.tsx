import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Crown } from "lucide-react";
import { db } from "@/db";
import { Card, PageHeader } from "@/components/ui/primitives";
import { AddAdmin, AdminRoster, PermissionMatrix } from "@/components/admin/roles-manager";
import { BadgesManager } from "@/components/admin/badges-manager";
import { requireAdmin } from "@/server/session";
import { listBadgesWithHolders } from "@/server/services/badges";
import { getRolePermissionMatrix, listAdmins } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Roles & badges" };

export default async function RolesPage() {
  const actor = await requireAdmin();
  const canRoles = actor.permissions.has("roles.manage");
  const canBadges = actor.permissions.has("badges.manage");
  if (!canRoles && !canBadges) notFound();

  const [admins, matrix, badges] = await Promise.all([
    canRoles ? listAdmins(db, actor) : Promise.resolve([]),
    canRoles ? getRolePermissionMatrix(db, actor) : Promise.resolve(null),
    listBadgesWithHolders(db, actor),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Roles & badges"
        description="Assign executive titles like President and General Secretary, and manage admin permissions."
        actions={canRoles ? <AddAdmin viewerRole={actor.role} /> : null}
      />
      {actor.role === "super_admin" ? (
        <p className="flex items-center gap-2 rounded-xl border border-lime-text/25 bg-lime/12 px-3.5 py-2.5 text-sm text-lime-text">
          <Crown className="size-4 shrink-0" /> You’re a super admin — you can appoint admins, assign club badges, and edit the role matrix.
        </p>
      ) : null}

      <BadgesManager badges={badges} canManage={canBadges} />

      {canRoles && matrix ? (
        <>
          <Card>
            <div className="border-b border-line p-5">
              <h2 className="text-lg font-semibold">Admins &amp; moderators ({admins.length})</h2>
            </div>
            <AdminRoster admins={admins} viewer={{ userId: actor.userId, role: actor.role }} />
          </Card>
          <PermissionMatrix permissions={matrix.permissions} roles={matrix.roles} editable={matrix.editable} />
        </>
      ) : null}
    </div>
  );
}
