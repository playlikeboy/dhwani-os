"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Segmented } from "@/components/ui/form";
import { ACTIVITY_RANGES, RANGE_LABELS, type ActivityRange } from "@/lib/contribution";

export function RangeTabs({ value }: { value: ActivityRange }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <Segmented
      aria-label="Graph range"
      value={value}
      options={ACTIVITY_RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))}
      onChange={(r) => {
        const next = new URLSearchParams(params.toString());
        next.set("range", r);
        router.replace(`${pathname}?${next.toString()}`, { scroll: false });
      }}
    />
  );
}

export function parseRange(v: string | string[] | undefined): ActivityRange {
  const s = Array.isArray(v) ? v[0] : v;
  return (ACTIVITY_RANGES as string[]).includes(s ?? "") ? (s as ActivityRange) : "1y";
}
