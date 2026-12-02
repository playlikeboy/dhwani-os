"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/form";

/** URL-synced debounced search input. */
export function SearchBox({ placeholder, param = "q" }: { placeholder: string; param?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [v, setV] = React.useState(params.get(param) ?? "");
  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get(param) ?? "") === v.trim()) return;
      const next = new URLSearchParams(params.toString());
      if (v.trim()) next.set(param, v.trim());
      else next.delete(param);
      next.delete("page");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    }, 300);
    return () => clearTimeout(t);
  }, [v, params, param, pathname, router]);
  return (
    <label className="relative block">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="pl-10" aria-label={placeholder} />
    </label>
  );
}
