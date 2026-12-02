"use client";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Segmented } from "@/components/ui/form";
import { ACTIVITY_RANGES, RANGE_LABELS, type ActivityRange } from "@/lib/contribution";

function RangeTabsInner({ value }: { value: ActivityRange }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <Segmented
      aria-label="Graph range"
      value={value}
      options={ACTIVITY_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))}
      onChange={(r) => {
        const next = new URLSearchParams(params?.toString() ?? "");
        next.set("range", r);
        router.replace(`${pathname}?${next.toString()}`, { scroll: false });
      }}
    />
  );
}

export function RangeTabs({ value }: { value: ActivityRange }) {
  return (
    <Suspense fallback={<div className="h-10 w-64 rounded-full bg-surface-2" aria-hidden />}>
      <RangeTabsInner value={value} />
    </Suspense>
  );
}
