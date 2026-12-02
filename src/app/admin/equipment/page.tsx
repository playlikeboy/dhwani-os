import type { Metadata } from "next";
import { db } from "@/db";
import { getEquipment, listEquipment, listEquipmentRequests } from "@/server/services/equipment";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminInventory } from "@/components/equipment/admin-inventory";

export const metadata: Metadata = { title: "Equipment" };

export default async function AdminEquipmentPage() {
  const actor = await requireAdmin("equipment.manage");
  const [items, requests] = await Promise.all([
    listEquipment(db, actor, { includeRetired: true }),
    listEquipmentRequests(db, actor, {}),
  ]);
  const details = await Promise.all(items.map((i) => getEquipment(db, actor, i.id)));
  return (
    <div>
      <PageHeader eyebrow="// backline inventory" title="Equipment" description="Instruments, PA and accessories — condition, maintenance and loans." />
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
    </div>
  );
}
