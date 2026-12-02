import Link from "next/link";
import { Megaphone, Pin } from "lucide-react";
import type { listAnnouncements } from "@/server/services/announcements";
import { Avatar, Badge, Card, CardHeader, EmptyState } from "@/components/ui/primitives";
import { MicIcon } from "@/components/music/art";
import { relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export type AnnouncementRow = Awaited<ReturnType<typeof listAnnouncements>>[number];

/** Dashboard feed (server component). Pass the result of listAnnouncements(). */
export function AnnouncementFeed({ items, className, limit = 5 }: { items: AnnouncementRow[]; className?: string; limit?: number }) {
  const shown = items.slice(0, limit);
  return (
    <Card className={className} id="announcements">
      <CardHeader eyebrow="// from the mic" title="Announcements" />
      {shown.length === 0 ? (
        <EmptyState
          art={<MicIcon className="size-12" />}
          title="All quiet on the mic"
          description="Club notices and band updates will appear here."
          className="py-8"
        />
      ) : (
        <ul className="space-y-2 p-3">
          {shown.map((a) => (
            <li
              key={a.id}
              className={cn(
                "relative rounded-2xl p-4",
                a.priority === "urgent"
                  ? "bg-coral/10 ring-1 ring-coral/30"
                  : a.priority === "important"
                    ? "bg-amber/10 ring-1 ring-amber/30"
                    : "bg-surface-2",
              )}
            >
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                {a.pinned ? (
                  <Badge tone="outline">
                    <Pin className="size-3" /> Pinned
                  </Badge>
                ) : null}
                {a.priority !== "normal" ? (
                  <Badge tone={a.priority === "urgent" ? "coral" : "amber"}>
                    <Megaphone className="size-3" /> {a.priority === "urgent" ? "Urgent" : "Important"}
                  </Badge>
                ) : null}
                {a.scope === "band" && a.bandName ? (
                  <Link href={`/bands/${a.bandSlug}`}>
                    <Badge tone="sage">{a.bandName}</Badge>
                  </Link>
                ) : null}
              </div>
              <h3 className="font-semibold leading-snug">{a.title}</h3>
              <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm text-ink-2">{a.body}</p>
              <p className="mt-3 flex items-center gap-2 text-xs text-ink-3">
                <Avatar name={a.authorName} src={a.authorImage} size="xs" />
                {a.authorName} · {relativeTime(a.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
