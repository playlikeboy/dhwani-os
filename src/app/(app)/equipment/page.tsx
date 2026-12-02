import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { listEquipment, listEquipmentRequests } from "@/server/services/equipment";
import { listMyReports, openReportSummaries } from "@/server/services/equipment-reports";
import { listMyBookings } from "@/server/services/bookings";
import { requireMember } from "@/server/session";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { GearCatalogue, type OpenIssue } from "@/components/equipment/gear-catalogue";
import { MyRequests } from "@/components/equipment/my-requests";
import { ReportIssueButton } from "@/components/equipment/report-issue";
import { REPAIR_META } from "@/components/equipment/status";
import { relativeTime } from "@/lib/time";

export const metadata: Metadata = { title: "Gear" };

export default async function EquipmentPage() {
  const actor = await requireMember();
  const [items, requests, bookings, myReports] = await Promise.all([
    listEquipment(db, actor, { includeRetired: false }),
    listEquipmentRequests(db, actor, { mine: true }),
    listMyBookings(db, actor.userId, { scope: "upcoming", limit: 20 }),
    listMyReports(db, actor),
  ]);
  const summaries = await openReportSummaries(db, items.map((i) => i.id));
  const issues: Record<string, OpenIssue> = {};
  for (const [id, s] of summaries) {
    issues[id] = {
      severity: s.severity,
      status: s.status,
      description: s.description,
      reporterName: s.reporterName,
      createdAt: s.createdAt.toISOString(),
      openCount: s.openCount,
      photoCount: s.photoCount,
    };
  }
  const reportable = items.map((i) => ({ id: i.id, name: i.name, category: i.category }));
  const canManage = actor.permissions.has("equipment.manage") || actor.permissions.has("equipment.repair");
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// backline status"
        title="Gear"
        description="What works, what's broken and what's being fixed — check before you plug in."
        actions={
          <div className="flex flex-wrap gap-2">
            <ReportIssueButton items={reportable} />
            {canManage ? (
              <Button asChild variant="outline">
                <Link href="/admin/equipment">Manage</Link>
              </Button>
            ) : null}
          </div>
        }
      />
      <GearCatalogue
        items={items}
        issues={issues}
        bookings={bookings.map((b) => ({ id: b.id, title: b.title, startsAt: b.startsAt.toISOString() }))}
      />
      {myReports.length > 0 ? (
        <Card className="p-5">
          <p className="label-mono mb-1">// my reports</p>
          <h2 className="mb-4 text-xl font-semibold">Issues you reported</h2>
          <ul className="divide-y divide-line">
            {myReports.slice(0, 8).map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {r.equipmentId ? (
                      <Link href={`/equipment/${r.equipmentId}`} className="hover:underline">
                        {items.find((i) => i.id === r.equipmentId)?.name ?? "Equipment"}
                      </Link>
                    ) : (
                      r.unlistedName
                    )}
                  </p>
                  <p className="truncate text-xs text-ink-3">
                    {r.description} · {relativeTime(r.createdAt)}
                  </p>
                </div>
                <Badge tone={REPAIR_META[r.status].tone}>{REPAIR_META[r.status].label}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card className="p-5">
        <p className="label-mono mb-1">// my requests</p>
        <h2 className="mb-4 text-xl font-semibold">Requests</h2>
        <MyRequests
          requests={requests.map((r) => ({
            id: r.id,
            equipmentName: r.equipmentName,
            equipmentCategory: r.equipmentCategory,
            quantity: r.quantity,
            status: r.status,
            bookingTitle: r.bookingTitle,
            bookingStartsAt: r.bookingStartsAt ? r.bookingStartsAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
          }))}
        />
      </Card>
    </div>
  );
}
