import type { Metadata } from "next";
import QRCode from "qrcode";
import { db } from "@/db";
import { PageHeader } from "@/components/ui/primitives";
import { RoomAdmin } from "@/components/bookings/room-admin";
import { env } from "@/lib/env";
import { getRoomAdmin, listOpenOverrides, listRoomBlocks } from "@/server/services/rooms";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Room & schedule" };

export default async function AdminRoomsPage() {
  const actor = await requireAdmin("rooms.manage");
  const room = await getRoomAdmin(db, actor);
  const [blocks, overrides] = await Promise.all([
    listRoomBlocks(db, actor, { roomId: room.id, includePast: true, includeCancelled: true }),
    listOpenOverrides(db, actor, { roomId: room.id, includePast: false }),
  ]);
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? env.appUrl).replace(/\/$/, "");
  const checkInUrl = `${base}/check-in?code=${encodeURIComponent(room.checkInCode)}`;
  const qrSvg = await QRCode.toString(checkInUrl, {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#0b0b0aff", light: "#ffffffff" },
  });
  const now = Date.now();
  const recent = blocks.filter((b) => b.endsAt.getTime() > now - 30 * 86_400_000).slice(0, 40);
  return (
    <>
      <PageHeader
        eyebrow="Music room"
        title="Room & schedule"
        description="Weekly opening hours, BIT Mesra holidays & vacations, maintenance blocks, and the attendance QR."
      />
      <RoomAdmin
        room={{
          id: room.id,
          name: room.name,
          description: room.description,
          location: room.location,
          capacity: room.capacity,
          isActive: room.isActive,
        }}
        windows={room.windows}
        overrides={overrides}
        code={room.checkInCode}
        checkInUrl={checkInUrl}
        qrSvg={qrSvg}
        blocks={recent.map((b) => ({
          id: b.id,
          startsAt: b.startsAt,
          endsAt: b.endsAt,
          reason: b.reason,
          cancelledAt: b.cancelledAt,
          createdByName: b.createdByName,
        }))}
      />
    </>
  );
}
