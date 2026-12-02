import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inArray } from "drizzle-orm";
import { ArrowLeft, CheckCircle2, Clock, XCircle } from "lucide-react";
import { db } from "@/db";
import { bands } from "@/db/schema";
import { requireAdmin } from "@/server/session";
import { AppError } from "@/server/errors";
import { describeAudience, getCampaign } from "@/server/services/campaigns";
import { renderEmail } from "@/server/email/template";
import { Card, CardHeader, PageHeader, Stat } from "@/components/ui/primitives";
import { CampaignStatusBadge } from "@/components/communications/campaign-status";
import { CampaignActions } from "@/components/communications/campaign-actions";
import { PreviewFrame } from "@/components/communications/composer";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Email campaign" };

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin("communications.send");
  const { id } = await params;
  let c: Awaited<ReturnType<typeof getCampaign>>;
  try {
    c = await getCampaign(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const bandNames = c.audienceBandIds.length
    ? (await db.select({ name: bands.name }).from(bands).where(inArray(bands.id, c.audienceBandIds))).map((b) => b.name)
    : [];
  const { html } = renderEmail({
    eyebrow: "Official · Dhwani",
    title: c.subject,
    body: c.body,
    footerNote: "You're receiving this because you're a registered member of Dhwani, the music society of BIT Mesra.",
  });
  const pendingCount = c.recipients.filter((r) => r.status === "queued" || r.status === "sending").length;
  const failed = c.recipients.filter((r) => r.status === "failed" || r.status === "skipped");

  return (
    <div>
      <Link href="/admin/communications?tab=history" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> All emails
      </Link>
      <PageHeader
        eyebrow={<CampaignStatusBadge status={c.status} />}
        title={c.subject}
        description={`${describeAudience(c, bandNames)} · created by ${c.createdByName}`}
        actions={<CampaignActions id={c.id} status={c.status} failed={c.failedCount} />}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem] [&>*]:min-w-0">
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Recipients" value={c.recipientCount} />
            <Stat label="Delivered" value={c.sentCount} />
            <Stat label="Failed" value={c.failedCount} />
            <Stat label="In queue" value={pendingCount} />
          </div>
          <Card className="p-5 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="label-mono">created</dt>
                <dd className="mt-1">{formatDateTime(c.createdAt)}</dd>
              </div>
              {c.scheduledAt ? (
                <div>
                  <dt className="label-mono">scheduled for</dt>
                  <dd className="mt-1">{formatDateTime(c.scheduledAt)} IST</dd>
                </div>
              ) : null}
              {c.startedAt ? (
                <div>
                  <dt className="label-mono">sending started</dt>
                  <dd className="mt-1">{formatDateTime(c.startedAt)}</dd>
                </div>
              ) : null}
              {c.finishedAt ? (
                <div>
                  <dt className="label-mono">finished</dt>
                  <dd className="mt-1">{formatDateTime(c.finishedAt)}</dd>
                </div>
              ) : null}
            </dl>
          </Card>
          {failed.length ? (
            <Card className="p-0">
              <CardHeader eyebrow="// bounced" title={`Failed deliveries (${failed.length})`} />
              <ul className="divide-y divide-line">
                {failed.map((r) => (
                  <li key={r.userId} className="flex items-start gap-3 px-5 py-3 text-sm">
                    <XCircle className="mt-0.5 size-4 shrink-0 text-coral" />
                    <div className="min-w-0">
                      <p className="font-medium">
                        {r.name} <span className="font-normal text-ink-3">· {r.email}</span>
                      </p>
                      <p className="break-words text-xs text-coral">{r.lastError ?? "Unknown error"}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          <Card className="p-0">
            <CardHeader eyebrow="// delivery log" title="Recipients" />
            {c.recipients.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-ink-3">Recipients are fixed when the email is sent.</p>
            ) : (
              <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
                {c.recipients.map((r) => (
                  <li key={r.userId} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    {r.status === "sent" ? (
                      <CheckCircle2 className="size-4 shrink-0 text-lime-text" />
                    ) : r.status === "failed" || r.status === "skipped" ? (
                      <XCircle className="size-4 shrink-0 text-coral" />
                    ) : (
                      <Clock className="size-4 shrink-0 text-ink-3" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {r.name} <span className="text-ink-3">· {r.email}</span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-3">{r.sentAt ? formatDateTime(r.sentAt) : (r.status ?? "—")}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div>
          <p className="label-mono mb-2">// as delivered</p>
          <PreviewFrame html={html} />
        </div>
      </div>
    </div>
  );
}
