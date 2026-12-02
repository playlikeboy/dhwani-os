import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notifications, userProfiles } from "@/db/schema";
import { ROLE_LABEL } from "@/lib/permissions";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { batchBadge } from "@/lib/utils";
import type { Actor } from "./actor";
import { keyChipFor } from "./services/keys";
import type { ShellUser } from "@/components/shell/app-shell";

export async function shellUserFor(actor: Actor): Promise<ShellUser> {
  const [[unread], [profile], keys] = await Promise.all([
    db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt))),
    db
      .select({ entryYear: userProfiles.entryYear, primaryRole: userProfiles.primaryRole })
      .from(userProfiles)
      .where(eq(userProfiles.userId, actor.userId)),
    actor.state === "active" ? keyChipFor(db, actor.userId).catch(() => null) : Promise.resolve(null),
  ]);
  return {
    name: actor.displayName,
    image: actor.image,
    roleLabel:
      actor.role !== "member"
        ? ROLE_LABEL[actor.role]
        : profile
          ? ROLE_LABELS[profile.primaryRole as MusicalRole]
          : "Member",
    batch: batchBadge(profile?.entryYear),
    isAdmin: actor.isAdmin,
    permissions: [...actor.permissions],
    unread: unread?.n ?? 0,
    keys,
  };
}
