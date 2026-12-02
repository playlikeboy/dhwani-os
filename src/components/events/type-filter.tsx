"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { EVENT_TYPES, EVENT_TYPE_LABELS } from "./labels";

export function EventTypeFilter() {
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("type");
  const href = (type: string | null) => {
    const p = new URLSearchParams(params);
    if (type) p.set("type", type);
    else p.delete("type");
    const s = p.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const chip = (active: boolean) =>
    cn(
      "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium transition-all active:scale-95",
      active ? "bg-ink text-bg" : "border border-line-strong/70 text-ink-2 hover:text-ink",
    );
  return (
    <nav aria-label="Filter by type" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
      <Link href={href(null)} className={chip(!current)} scroll={false}>
        All
      </Link>
      {EVENT_TYPES.map((t) => (
        <Link key={t} href={href(t)} className={chip(current === t)} scroll={false}>
          {EVENT_TYPE_LABELS[t]}
        </Link>
      ))}
    </nav>
  );
}
