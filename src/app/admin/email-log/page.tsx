import type { Metadata } from "next";
import Link from "next/link";
import { MailCheck, MailWarning, Send, Timer } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, Stat } from "@/components/ui/primitives";
import { EmailLogList, RetryAllButton, type EmailLogRow } from "@/components/admin/email-log-list";
import { SearchBox } from "@/components/admin/search-box";
import { TabLinks } from "@/components/admin/tab-links";
import { formatDateTime, relativeTime } from "@/lib/time";
import { requireAdmin } from "@/server/session";
import { EMAIL_STATUSES, emailLogCounts, listEmailLogs, type EmailStatus } from "@/server/services/email-log";

export const metadata: Metadata = { title: "Email delivery" };
const PAGE = 50;

export default async function EmailLogPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const actor = await requireAdmin("communications.send");
  const sp = await searchParams;
  const status = (EMAIL_STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as EmailStatus) : undefined;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const [{ items, total }, stats] = await Promise.all([
    listEmailLogs(db, actor, { status, q: sp.q || undefined, limit: PAGE, offset: (page - 1) * PAGE }),
    emailLogCounts(db, actor),
  ]);
  const now = new Date();
  const rows: EmailLogRow[] = items.map((i) => ({
    id: i.id,
    toEmail: i.toEmail,
    subject: i.subject,
    template: i.template,
    status: i.status,
    attempts: i.attempts,
    lastError: i.lastError,
    campaign: Boolean(i.campaignId),
    createdAt: i.createdAt.toISOString(),
    sentAt: i.sentAt?.toISOString() ?? null,
    nextAttemptAt: i.nextAttemptAt.toISOString(),
    createdLabel: relativeTime(i.createdAt, now),
    sentLabel: i.sentAt ? formatDateTime(i.sentAt) : null,
    nextLabel: relativeTime(i.nextAttemptAt, now),
  }));
  const failedTotal = stats.counts.failed + stats.counts.skipped;
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const href = (patch: Record<string, string | undefined>) => {
    const n = new URLSearchParams();
    const merged = { status, q: sp.q, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) n.set(k, v);
    const qs = n.toString();
    return qs ? `?${qs}` : "/admin/email-log";
  };
  const all = Object.values(stats.counts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="// outbox"
        title="Email delivery"
        description="Every email Dhwani OS sends goes through this queue. Failed emails can be retried — people who already received one never get it twice."
        actions={<RetryAllButton count={failedTotal} disabled={!stats.configured} />}
      />

      {!stats.configured ? (
        <Card className="flex items-start gap-3 border-amber/40 bg-amber/10 p-4">
          <MailWarning className="mt-0.5 size-5 shrink-0 text-amber" />
          <div className="text-sm">
            <p className="font-semibold">Email delivery isn’t configured</p>
            <p className="text-ink-2">
              Set <code className="font-mono">RESEND_API_KEY</code> and <code className="font-mono">EMAIL_FROM</code> on the server.
              Until then emails are recorded here as “Not sent” — in-app and push notifications still work.
            </p>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <Stat label="sent · 24h" value={stats.sentLast24h} icon={<Send />} accent />
        <Stat label="delivered" value={stats.counts.sent} icon={<MailCheck />} />
        <Stat label="waiting" value={stats.counts.queued + stats.counts.sending} icon={<Timer />} />
        <Stat label="failed" value={failedTotal} icon={<MailWarning />} hint={stats.counts.skipped ? `${stats.counts.skipped} not sent (unconfigured)` : undefined} />
      </div>

      <div className="space-y-3">
        <TabLinks
          active={status ?? "all"}
          tabs={[
            { key: "all", label: "All", href: href({ status: undefined, page: undefined }), count: all },
            { key: "failed", label: "Failed", href: href({ status: "failed", page: undefined }), count: stats.counts.failed, tone: "coral" },
            { key: "skipped", label: "Not sent", href: href({ status: "skipped", page: undefined }), count: stats.counts.skipped, tone: "coral" },
            { key: "queued", label: "Queued", href: href({ status: "queued", page: undefined }), count: stats.counts.queued },
            { key: "sent", label: "Sent", href: href({ status: "sent", page: undefined }), count: stats.counts.sent },
          ]}
        />
        <SearchBox placeholder="Search recipient or subject…" />
      </div>

      <Card className="p-1">
        {rows.length === 0 ? (
          <EmptyState art={<MailCheck className="size-10" />} title="Nothing here" description="No emails match these filters." />
        ) : (
          <EmailLogList rows={rows} canRetry={stats.configured} />
        )}
      </Card>

      {pages > 1 ? (
        <nav className="flex items-center justify-center gap-2" aria-label="Pagination">
          {page > 1 ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href({ page: String(page - 1) })}>Newer</Link>
            </Button>
          ) : null}
          <span className="label-mono px-2">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button asChild variant="outline" size="sm">
              <Link href={href({ page: String(page + 1) })}>Older</Link>
            </Button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
