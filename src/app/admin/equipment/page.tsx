import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { can } from "@/server/actor";
import { getEquipment, listEquipment, listEquipmentRequests } from "@/server/services/equipment";
import { listRepairQueue } from "@/server/services/equipment-reports";
import { requireAdmin } from "@/server/session";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { TabLinks } from "@/components/admin/tab-links";
import { AdminInventory } from "@/components/equipment/admin-inventory";
import { GearArt } from "@/components/equipment/gear-art";
import { LinkReportControls } from "@/components/equipment/link-report";
import { ReportCard } from "@/components/equipment/report-card";
import { StatusPill } from "@/components/equipment/status-light";
import { relativeTime } from "@/lib/time";

export const metadata: Metadata = { title: "Equipment" };

export default async function AdminEquipmentPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const actor = await requireAdmin();
  const canManage = can(actor, "equipment.manage");
  const canRepair = can(actor, "equipment.repair");
  if (!canManage && !canRepair) notFound();
  const { tab: rawTab } = await searchParams;
  const tab = !canManage ? "repairs" : rawTab === "repairs" && canRepair ? "repairs" : rawTab === "history" && canRepair ? "history" : "inventory";
  const queue = canRepair ? await listRepairQueue(db, actor, { includeDone: tab === "history" }) : [];
  const openCount = canRepair ? (tab === "history" ? queue.filter((r) => r.status !== "verified" && r.status !== "closed").length : queue.length) : 0;

  const tabs = [
    ...(canManage ? [{ key: "inventory", label: "Inventory", href: "/admin/equipment" }] : []),
    ...(canRepair
      ? [
          { key: "repairs", label: "Repair queue", href: "/admin/equipment?tab=repairs", count: openCount, tone: "coral" as const },
          { key: "history", label: "All reports", href: "/admin/equipment?tab=history" },
        ]
      : []),
  ];

  let body: React.ReactNode;
  if (tab === "inventory") {
    const [items, requests] = await Promise.all([listEquipment(db, actor, { includeRetired: true }), listEquipmentRequests(db, actor, {})]);
    const details = await Promise.all(items.map((i) => getEquipment(db, actor, i.id)));
    body = (
      <AdminInventory
        items={details.map((d) => ({
          id: d.id,
          name: d.name,
          category: d.category,
          brand: d.brand,
          imageUrl: d.imageUrl,
          quantity: d.quantity,
          available: d.available,
          condition: d.condition,
          storageLocation: d.storageLocation,
          notes: d.notes,
          isActive: d.isActive,
          status: d.status,
          maintenance: d.maintenance.map((m) => ({
            id: m.id,
            description: m.description,
            conditionAfter: m.conditionAfter,
            performedAt: m.performedAt.toISOString(),
            recordedByName: m.recordedByName,
          })),
        }))}
        requests={requests.map((r) => ({
          id: r.id,
          equipmentName: r.equipmentName,
          equipmentCategory: r.equipmentCategory,
          userName: r.userName,
          userImage: r.userImage,
          quantity: r.quantity,
          status: r.status,
          note: r.note,
          bookingTitle: r.bookingTitle,
          bookingStartsAt: r.bookingStartsAt ? r.bookingStartsAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
        }))}
      />
    );
  } else {
    const items = canManage ? (await listEquipment(db, actor, { includeRetired: false })).map((i) => ({ id: i.id, name: i.name })) : [];
    body =
      queue.length === 0 ? (
        <EmptyState
          art={<GearArt category="amplifier" className="size-14" />}
          title={tab === "history" ? "No reports yet" : "Nothing to fix"}
          description={tab === "history" ? "Issue reports from members will appear here." : "No open issue reports. Every reported fault has been verified or closed."}
          className="card"
        />
      ) : (
        <div className="space-y-3">
          {queue.map((r) => (
            <div key={r.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 px-1 text-sm">
                {r.item ? (
                  <>
                    <Link href={`/equipment/${r.item.id}`} className="font-semibold hover:underline">
                      {r.item.name}
                    </Link>
                    <StatusPill status={r.item.status} />
                  </>
                ) : (
                  <span className="font-semibold">
                    {r.unlistedName} <span className="ml-1 rounded-full bg-amber/15 px-2 py-0.5 text-xs font-medium text-amber">Not in inventory</span>
                  </span>
                )}
                <span className="ml-auto font-mono text-xs text-ink-3">open {relativeTime(r.createdAt)}</span>
              </div>
              {!r.item && canManage ? <LinkReportControls reportId={r.id} unlistedName={r.unlistedName ?? ""} items={items} /> : null}
              <ReportCard
                report={{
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
                }}
                canRepair={canRepair}
                defaultOpen={tab === "repairs"}
              />
            </div>
          ))}
        </div>
      );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="// backline inventory"
        title="Equipment"
        description="Inventory, loans, issue reports and repairs. Only verification turns an item green."
      />
      {tabs.length > 1 ? <TabLinks tabs={tabs} active={tab} /> : null}
      {body}
    </div>
  );
}
