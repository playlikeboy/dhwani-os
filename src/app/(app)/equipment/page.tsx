import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/db";
import { listEquipment, listEquipmentRequests } from "@/server/services/equipment";
import { listMyBookings } from "@/server/services/bookings";
import { requireMember } from "@/server/session";
import { Card, PageHeader } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { GearCatalogue } from "@/components/equipment/gear-catalogue";
import { MyRequests } from "@/components/equipment/my-requests";

export const metadata: Metadata = { title: "Gear" };

export default async function EquipmentPage() {
  const actor = await requireMember();
  const [items, requests, bookings] = await Promise.all([
    listEquipment(db, actor, { includeRetired: false }),
    listEquipmentRequests(db, actor, { mine: true }),
    listMyBookings(db, actor.userId, { scope: "upcoming", limit: 20 }),
  ]);
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// backline"
        title="Gear"
        description="Amps, mics, keys and cables in the club room. Request what you need for your session."
        actions={
          actor.permissions.has("equipment.manage") ? (
            <Button asChild variant="outline">
              <Link href="/admin/equipment">Manage inventory</Link>
            </Button>
          ) : null
        }
      />
      <GearCatalogue
        items={items}
        bookings={bookings.map((b) => ({ id: b.id, title: b.title, startsAt: b.startsAt.toISOString() }))}
      />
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
