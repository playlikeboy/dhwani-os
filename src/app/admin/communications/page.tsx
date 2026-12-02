import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { Inbox, Mail } from "lucide-react";
import { db } from "@/db";
import { bands, emailCampaignRecipients, userProfiles, users } from "@/db/schema";
import { requireAdmin } from "@/server/session";
import { describeAudience, getCampaign, listCampaigns } from "@/server/services/campaigns";
import { emailConfigured } from "@/server/email/outbox";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { TabLinks } from "@/components/admin/tab-links";
import { CampaignComposer, type ComposerDraft } from "@/components/communications/composer";
import { CampaignStatusBadge } from "@/components/communications/campaign-status";
import { formatDateTime, relativeTime } from "@/lib/time";
import type { CampaignAudience } from "@/lib/validation/communications";

export const metadata: Metadata = { title: "Communications" };

export default async function CommunicationsPage({ searchParams }: { searchParams: Promise<{ tab?: string; edit?: string }> }) {
  const actor = await requireAdmin("communications.send");
  const sp = await searchParams;
  const tab = sp.tab === "history" ? "history" : "compose";
  const campaigns = await listCampaigns(db, actor);
  const configured = emailConfigured();

  return (
    <div>
      <PageHeader
        eyebrow="// mailroom"
        title="Communications"
        description="Official email to Dhwani members — one private copy each, delivered in the background."
      />
      {!configured ? (
        <p className="mb-5 rounded-2xl bg-amber/10 p-4 text-sm text-amber">
          Email delivery isn’t configured on this server (RESEND_API_KEY / EMAIL_FROM). You can compose and preview, but sends will be logged as
          “Not sent” until it is.
        </p>
      ) : null}
      <div className="mb-6">
        <TabLinks
          active={tab}
          tabs={[
            { key: "compose", label: sp.edit ? "Edit draft" : "Compose", href: "/admin/communications" },
            { key: "history", label: "History", href: "/admin/communications?tab=history", count: campaigns.length },
          ]}
        />
      </div>
      {tab === "compose" ? <ComposeTab actorDraftId={sp.edit} actor={actor} /> : <HistoryTab rows={campaigns} />}
    </div>
  );
}

async function ComposeTab({ actorDraftId, actor }: { actorDraftId?: string; actor: Awaited<ReturnType<typeof requireAdmin>> }) {
  const bandRows = await db.select({ id: bands.id, name: bands.name }).from(bands).where(eq(bands.status, "approved")).orderBy(bands.name);
  const yearRows = await db
    .selectDistinct({ y: userProfiles.entryYear })
    .from(userProfiles)
    .where(isNotNull(userProfiles.entryYear))
    .orderBy(userProfiles.entryYear);
  const thisYear = new Date().getFullYear();
  const years = [...new Set([...yearRows.map((r) => r.y!), thisYear - 4, thisYear - 3, thisYear - 2, thisYear - 1, thisYear])]
    .filter((y) => y >= thisYear - 6 && y <= thisYear)
    .sort();

  let draft: ComposerDraft | null = null;
  if (actorDraftId) {
    try {
      const c = await getCampaign(db, actor, actorDraftId);
      if (c.status === "draft" || c.status === "scheduled") {
        const selected =
          c.audience === "selected"
            ? await db
                .select({ id: emailCampaignRecipients.userId, name: sql<string>`coalesce(${userProfiles.displayName}, ${users.name})` })
                .from(emailCampaignRecipients)
                .innerJoin(users, eq(users.id, emailCampaignRecipients.userId))
                .leftJoin(userProfiles, eq(userProfiles.userId, emailCampaignRecipients.userId))
                .where(and(eq(emailCampaignRecipients.campaignId, c.id)))
            : [];
        draft = {
          id: c.id,
          subject: c.subject,
          body: c.body,
          audience: c.audience as CampaignAudience,
          audienceYear: c.audienceYear,
          audienceBandIds: c.audienceBandIds,
          selected,
        };
      }
    } catch {
      draft = null;
    }
  }
  return <CampaignComposer key={draft?.id ?? "new"} bands={bandRows} years={years} draft={draft} />;
}

function HistoryTab({ rows }: { rows: Awaited<ReturnType<typeof listCampaigns>> }) {
  if (rows.length === 0)
    return <EmptyState className="card" art={<Inbox className="size-12 text-ink-3" />} title="No emails yet" description="Campaigns you save or send show up here." />;
  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-line">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/admin/communications/${c.id}`} className="flex items-center gap-4 p-4 transition hover:bg-surface-2">
              <span className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 sm:flex">
                <Mail className="size-5 text-ink-2" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-semibold">{c.subject}</p>
                  <CampaignStatusBadge status={c.status} />
                </div>
                <p className="mt-0.5 truncate text-xs text-ink-3">
                  {describeAudience(c)} · by {c.createdByName} ·{" "}
                  {c.status === "scheduled" && c.scheduledAt
                    ? `goes out ${formatDateTime(c.scheduledAt)}`
                    : c.startedAt
                      ? `sent ${formatDateTime(c.startedAt)}`
                      : `edited ${relativeTime(c.updatedAt)}`}
                </p>
              </div>
              {c.recipientCount > 0 ? (
                <div className="text-right text-xs tabular-nums">
                  <p className="text-base font-semibold">{c.recipientCount}</p>
                  <p className="text-ink-3">
                    {c.sentCount} sent{c.failedCount ? <span className="text-coral"> · {c.failedCount} failed</span> : null}
                  </p>
                </div>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
