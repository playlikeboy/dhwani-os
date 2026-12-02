import type { Metadata } from "next";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { db } from "@/db";
import { listNotifications } from "@/server/services/notifications";
import { requireMember } from "@/server/session";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { HeadphonesIcon } from "@/components/music/art";
import { NotificationList } from "@/components/notifications/notification-list";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const actor = await requireMember();
  const items = await listNotifications(db, actor.userId, { limit: 100 });
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        eyebrow="// incoming signal"
        title="Notifications"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings#notifications">
              <SlidersHorizontal /> Preferences
            </Link>
          </Button>
        }
      />
      {items.length === 0 ? (
        <EmptyState
          art={<HeadphonesIcon className="size-16" />}
          title="Nothing yet"
          description="Booking confirmations, band invites and event drops will land here."
          className="card"
        />
      ) : (
        <NotificationList
          items={items.map((n) => ({
            ...n,
            readAt: n.readAt ? n.readAt.toISOString() : null,
            createdAt: n.createdAt.toISOString(),
          }))}
        />
      )}
    </div>
  );
}
