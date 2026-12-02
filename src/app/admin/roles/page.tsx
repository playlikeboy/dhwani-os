import type { Metadata } from "next";
import { Crown } from "lucide-react";
import { db } from "@/db";
import { Card, PageHeader } from "@/components/ui/primitives";
import { AddAdmin, AdminRoster, PermissionMatrix } from "@/components/admin/roles-manager";
import { requireAdmin } from "@/server/session";
import { getRolePermissionMatrix, listAdmins } from "@/server/services/members-admin";

export const metadata: Metadata = { title: "Roles & admins" };

export default async function RolesPage() {
  const actor = await requireAdmin("roles.manage");
  const [admins, matrix] = await Promise.all([listAdmins(db, actor), getRolePermissionMatrix(db, actor)]);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// the executive body"
        title="Roles & admins"
        description="Who runs the club in Dhwani OS, and what each role can do."
        actions={<AddAdmin viewerRole={actor.role} />}
      />
      {actor.role === "super_admin" ? (
        <p className="flex items-center gap-2 rounded-2xl bg-lime/15 p-3 text-sm text-lime-text">
          <Crown className="size-4 shrink-0" /> You’re a super admin — you can appoint admins and edit the role matrix.
        </p>
      ) : null}
      <Card>
        <div className="p-5 pb-2">
          <p className="label-mono">// {admins.length} people</p>
          <h2 className="text-lg font-semibold">Admins & moderators</h2>
        </div>
        <AdminRoster admins={admins} viewer={{ userId: actor.userId, role: actor.role }} />
      </Card>
      <PermissionMatrix permissions={matrix.permissions} roles={matrix.roles} editable={matrix.editable} />
    </div>
  );
}
