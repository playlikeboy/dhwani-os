import { db } from "@/db";
import type { Actor } from "@/server/actor";
import { listImportantAnnouncements } from "@/server/services/announcements";
import { relativeTime } from "@/lib/time";
import { ImportantAnnouncementBannerClient } from "./important-banner-client";

/**
 * Dashboard banner (server component) for live important / urgent announcements.
 * Urgent = coral, important = amber. Ack-required notices persist until acknowledged;
 * others can be dismissed per device. Renders nothing when there's nothing live.
 */
export async function ImportantAnnouncementBanner({ actor, className }: { actor: Actor; className?: string }) {
  if (actor.state !== "active") return null;
  const rows = await listImportantAnnouncements(db, actor);
  if (rows.length === 0) return null;
  return (
    <div className={className}>
      <ImportantAnnouncementBannerClient
        items={rows.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          priority: r.priority === "urgent" ? "urgent" : "important",
          requiresAck: r.requiresAck,
          acknowledged: r.acknowledged,
          authorName: r.authorName,
          when: relativeTime(r.startsAt),
        }))}
      />
    </div>
  );
}
