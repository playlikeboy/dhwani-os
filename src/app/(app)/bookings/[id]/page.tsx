import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { BookingDetailView } from "@/components/bookings/booking-detail";
import { getBookingDetail } from "@/server/services/bookings";
import { AppError } from "@/server/errors";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Booking" };

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ code?: string }>;
}) {
  const actor = await requireMember();
  const { id } = await params;
  const { code } = await searchParams;
  let detail;
  try {
    detail = await getBookingDetail(db, actor, id);
  } catch (err) {
    if (err instanceof AppError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) notFound();
    throw err;
  }
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4">
        <Link href="/bookings">
          <ArrowLeft /> My bookings
        </Link>
      </Button>
      <BookingDetailView b={detail} initialCode={code} />
    </>
  );
}
