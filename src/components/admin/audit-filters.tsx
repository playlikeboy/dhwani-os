"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/ui/form";

export function AuditTypeFilter({ types }: { types: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <Select
      aria-label="Entity type"
      value={params.get("type") ?? ""}
      onChange={(e) => {
        const n = new URLSearchParams(params.toString());
        if (e.target.value) n.set("type", e.target.value);
        else n.delete("type");
        n.delete("page");
        router.replace(`${pathname}?${n.toString()}`, { scroll: false });
      }}
    >
      <option value="">All entities</option>
      {types.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </Select>
  );
}
