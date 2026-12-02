import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { CheckInFlow } from "@/components/bookings/check-in-flow";
import { requireMember } from "@/server/session";

export const metadata: Metadata = { title: "Check in" };

export default async function CheckInPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  await requireMember();
  const { code } = await searchParams;
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader eyebrow="// attendance" title="Check in" description="Only checked-in sessions count toward streaks and the leaderboard." />
      <CheckInFlow initialCode={code?.slice(0, 64)} />
    </div>
  );
}
