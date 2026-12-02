import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Clock, MapPin, ShieldCheck } from "lucide-react";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { getEquipmentStatusDetail, type ReportDetail } from "@/server/services/equipment-reports";
import { requireMember } from "@/server/session";
import { Card, EmptyState } from "@/components/ui/primitives";
import { GearArt } from "@/components/equipment/gear-art";
import { EQUIPMENT_CATEGORY_LABELS } from "@/components/equipment/labels";
import { ReportCard, type ReportView } from "@/components/equipment/report-card";
import { ReportIssueButton } from "@/components/equipment/report-issue";
import { SetStatusButton } from "@/components/equipment/repair-controls";
import { STATUS_META } from "@/components/equipment/status";
import { StatusLight, StatusPill } from "@/components/equipment/status-light";
import { formatDateTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Gear status" };

const toView = (r: ReportDetail): ReportView => ({
  id: r.id,
  description: r.description,
  severity: r.severity,
  status: r.status,
  location: r.location,
  reporterName: r.reporterName,
  reporterImage: r.reporterImage,
  createdAt: r.createdAt.toISOString(),
  photos: r.photos,
  timeline: r.timeline.map((t) => ({ ...t, at: t.at.toISOString() })),
});

export default async function EquipmentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireMember();
  let data;
  try {
    data = await getEquipmentStatusDetail(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { item, openReports, pastReports, history, canRepair } = data;
  const meta = STATUS_META[item.status];
  return (
    <div className="space-y-6">
      <Link href="/equipment" className="inline-flex items-center gap-1 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> All gear
      </Link>

      <section className={cn("card relative overflow-hidden p-5 sm:p-7", item.status === "damaged" && "ring-1 ring-danger/50")}>
        <div aria-hidden className={cn("pointer-events-none absolute -right-16 -top-16 size-56 rounded-full opacity-25 blur-3xl", meta.dot)} />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-3xl bg-surface-2 text-lime-text sm:size-28">
            {item.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.image} alt="" className="size-full object-cover" />
            ) : (
              <GearArt category={item.category} className="size-14" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="label-mono mb-1">// {EQUIPMENT_CATEGORY_LABELS[item.category as keyof typeof EQUIPMENT_CATEGORY_LABELS] ?? item.category}</p>
            <h1 className="font-display text-3xl font-semibold leading-tight sm:text-4xl">{item.name}</h1>
            <p className="mt-1 text-sm text-ink-3">
              {item.brand ? `${item.brand} · ` : ""}
              {item.quantity > 1 ? `${item.quantity} units` : "1 unit"}
              {item.storageLocation ? (
                <span className="ml-1 inline-flex items-center gap-0.5">
                  · <MapPin className="size-3" /> {item.storageLocation}
                </span>
              ) : null}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusPill status={item.status} className="px-3 py-1.5 text-sm" />
              <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                <Clock className="size-3" /> updated {relativeTime(item.statusUpdatedAt)}
              </span>
              {item.lastVerifiedAt ? (
                <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                  <ShieldCheck className="size-3" /> last verified {formatDateTime(item.lastVerifiedAt)}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
            <ReportIssueButton items={[{ id: item.id, name: item.name, category: item.category }]} defaultItemId={item.id} />
            {canRepair ? <SetStatusButton equipmentId={item.id} current={item.status} /> : null}
          </div>
        </div>
        {item.status === "damaged" ? (
          <p className="relative mt-5 flex items-start gap-2 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong>Do not use.</strong> {meta.hint}. The repair team has been notified.
            </span>
          </p>
        ) : item.status === "unknown" ? (
          <p className="relative mt-5 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
            Status not verified. If you use it and it works — or doesn't — let the repair team know.
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <StatusLight status={openReports.length ? item.status : "working"} /> Open issues
          <span className="font-mono text-sm text-ink-3">{openReports.length}</span>
        </h2>
        {openReports.length === 0 ? (
          <EmptyState
            art={<GearArt category={item.category} className="size-12" />}
            title="No open issues"
            description="Nobody has reported a problem with this item. Spot one? Report it so the next person knows."
            className="card"
          />
        ) : (
          openReports.map((r) => <ReportCard key={r.id} report={toView(r)} canRepair={canRepair} />)
        )}
      </section>

      {pastReports.length ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            Previous problems <span className="font-mono text-sm text-ink-3">{pastReports.length}</span>
          </h2>
          {pastReports.map((r) => (
            <ReportCard key={r.id} report={toView(r)} canRepair={canRepair} defaultOpen={false} />
          ))}
        </section>
      ) : null}

      {history.length ? (
        <Card className="p-5">
          <p className="label-mono mb-3">// status history</p>
          <ol className="space-y-3">
            {history.map((h) => (
              <li key={h.id} className="flex gap-3 text-sm">
                <StatusLight status={h.toStatus} className="mt-1.5" />
                <div className="min-w-0">
                  <p>
                    <span className="font-medium">{STATUS_META[h.toStatus].label}</span>
                    {h.fromStatus ? <span className="text-ink-3"> · was {STATUS_META[h.fromStatus].label.toLowerCase()}</span> : null}
                  </p>
                  <p className="line-clamp-2 text-ink-2">{h.reason}</p>
                  <p className="text-xs text-ink-3">
                    {h.byName ?? "System"} · {formatDateTime(h.at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      {item.notes ? (
        <Card className="p-5">
          <p className="label-mono mb-1">// notes</p>
          <p className="whitespace-pre-line text-sm text-ink-2">{item.notes}</p>
        </Card>
      ) : null}
    </div>
  );
}
