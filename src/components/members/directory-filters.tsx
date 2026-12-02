"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Input, Select } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { RoleIcon } from "@/components/music/art";
import { ACADEMIC_YEARS, MUSICAL_ROLES, ROLE_LABELS } from "@/lib/constants";
import { batchBadge, cn } from "@/lib/utils";

type Facets = { genres: string[]; instruments: string[]; entryYears: number[]; bands: Array<{ id: string; name: string }> };

export function DirectoryFilters({ facets }: { facets: Facets }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = React.useState(params.get("q") ?? "");
  const [more, setMore] = React.useState(
    Boolean(params.get("instrument") || params.get("genre") || params.get("year") || params.get("band")),
  );

  const set = React.useCallback(
    (key: string, value: string | null) => {
      const next = new URLSearchParams(params.toString());
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete("page");
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q) set("q", q.trim() || null);
    }, 300);
    return () => clearTimeout(t);
  }, [q, params, set]);

  const role = params.get("role");
  const batch = params.get("batch");
  const open = params.get("open") === "1";
  const activeCount = ["role", "instrument", "genre", "year", "batch", "band", "open", "q"].filter((k) => params.get(k)).length;

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search musicians by name…" className="pl-10" aria-label="Search musicians" />
        </label>
        <Button variant={more ? "secondary" : "outline"} size="icon" aria-label="More filters" aria-expanded={more} onClick={() => setMore((v) => !v)}>
          <SlidersHorizontal />
        </Button>
        {activeCount > 0 ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Clear filters"
            onClick={() => {
              setQ("");
              router.replace(pathname, { scroll: false });
            }}
          >
            <X />
          </Button>
        ) : null}
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
        <button
          type="button"
          aria-pressed={open}
          onClick={() => set("open", open ? null : "1")}
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-all active:scale-95",
            open ? "border-transparent bg-coral text-coral-ink" : "border-line-strong/70 text-ink-2 hover:text-ink",
          )}
        >
          Open to a band
        </button>
        {MUSICAL_ROLES.filter((r) => r !== "other").map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => set("role", role === r ? null : r)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-all active:scale-95",
              role === r
                ? "border-transparent bg-lime text-lime-ink shadow-[0_6px_18px_-8px_var(--lime)]"
                : "border-line-strong/70 text-ink-2 hover:text-ink",
            )}
          >
            <RoleIcon role={r} className="size-4" animate={role === r} />
            {ROLE_LABELS[r]}
          </button>
        ))}
      </div>

      {facets.entryYears.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label-mono mr-1">Batch</span>
          {facets.entryYears.map((y) => {
            const on = batch === String(y);
            return (
              <button
                key={y}
                type="button"
                aria-pressed={on}
                onClick={() => set("batch", on ? null : String(y))}
                className={cn(
                  "rounded-md border px-2 py-1 font-mono text-[11px] font-semibold tracking-wider transition-all active:scale-95",
                  on ? "border-transparent bg-lime text-lime-ink" : "border-line-strong/70 text-ink-2 hover:text-ink",
                )}
              >
                {batchBadge(y)}
              </button>
            );
          })}
        </div>
      ) : null}

      {more ? (
        <div className="grid animate-rise grid-cols-2 gap-2 sm:grid-cols-4">
          <Select aria-label="Instrument" value={params.get("instrument") ?? ""} onChange={(e) => set("instrument", e.target.value || null)}>
            <option value="">Any instrument</option>
            {facets.instruments.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </Select>
          <Select aria-label="Genre" value={params.get("genre") ?? ""} onChange={(e) => set("genre", e.target.value || null)}>
            <option value="">Any genre</option>
            {facets.genres.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
          <Select aria-label="Academic year" value={params.get("year") ?? ""} onChange={(e) => set("year", e.target.value || null)}>
            <option value="">Any year</option>
            {ACADEMIC_YEARS.map((y) => (
              <option key={y.value} value={y.value}>
                {y.label}
              </option>
            ))}
          </Select>
          <Select aria-label="Band" value={params.get("band") ?? ""} onChange={(e) => set("band", e.target.value || null)}>
            <option value="">Any band</option>
            {facets.bands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
    </div>
  );
}
