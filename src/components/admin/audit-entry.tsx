import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Avatar } from "@/components/ui/primitives";
import { formatDateTime, relativeTime } from "@/lib/time";

export type AuditItem = {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: Date;
  actorId: string | null;
  actorName: string | null;
  actorImage?: string | null;
};

export function entityHref(type: string, id: string | null): string | null {
  if (!id) return null;
  switch (type) {
    case "user":
      return `/admin/members/${id}`;
    case "band":
      return `/admin/bands/${id}`;
    case "booking":
      return `/bookings/${id}`;
    case "event":
      return `/admin/events/${id}`;
    default:
      return null;
  }
}

export function AuditEntry({ item }: { item: AuditItem }) {
  const href = entityHref(item.entityType, item.entityId);
  const hasMeta = item.metadata !== null && item.metadata !== undefined && Object.keys(item.metadata as object).length > 0;
  return (
    <details className="group rounded-2xl border border-transparent transition-colors open:border-line open:bg-surface-2/50 hover:bg-surface-2/50">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
        <Avatar name={item.actorName ?? "System"} src={item.actorImage ?? null} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">
            <span className="font-medium">{item.actorName ?? "System"}</span>{" "}
            <code className="rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px]">{item.action}</code>
          </p>
          <p className="truncate text-xs text-ink-3">
            {item.entityType}
            {item.entityId ? (
              href ? (
                <>
                  {" · "}
                  <Link href={href} className="font-mono underline decoration-line-strong underline-offset-2 hover:text-ink">
                    {item.entityId.slice(0, 8)}
                  </Link>
                </>
              ) : (
                <span className="font-mono"> · {item.entityId.slice(0, 12)}</span>
              )
            ) : null}
            {" · "}
            <time dateTime={item.createdAt.toISOString()} title={formatDateTime(item.createdAt)}>
              {relativeTime(item.createdAt)}
            </time>
          </p>
        </div>
        {hasMeta ? <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" /> : null}
      </summary>
      {hasMeta ? (
        <pre className="mx-3 mb-3 max-h-72 overflow-auto rounded-xl bg-ink p-3 font-mono text-[11.5px] leading-relaxed text-bg">
          {JSON.stringify(item.metadata, null, 2)}
        </pre>
      ) : null}
    </details>
  );
}
