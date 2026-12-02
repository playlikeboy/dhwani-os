"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Input, Select, Switch } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { MUSICAL_ROLES, ROLE_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";

const SORTS = [
  { value: "active", label: "Most active" },
  { value: "recent", label: "Newest" },
  { value: "members", label: "Biggest" },
  { value: "name", label: "A–Z" },
] as const;

export function BandFilters({ genres }: { genres: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = React.useState(params.get("q") ?? "");
  const [isPending, startTransition] = React.useTransition();
  const [more, setMore] = React.useState(Boolean(params.get("genre") || params.get("role") || params.get("open")));

  const update = React.useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v) next.set(k, v);
        else next.delete(k);
      }
      startTransition(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
    },
    [params, pathname, router],
  );

  React.useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get("q") ?? "") !== q) update({ q: q.trim() || null });
    }, 300);
    return () => clearTimeout(t);
  }, [q, params, update]);

  const sort = params.get("sort") ?? "active";
  const active = Boolean(params.get("genre") || params.get("role") || params.get("open") || params.get("q"));

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search bands, genres, vibes…"
            className="rounded-full pl-10"
            aria-label="Search bands"
            type="search"
          />
          {isPending ? (
            <span className="absolute right-4 top-1/2 size-2 -translate-y-1/2 animate-pulse rounded-full bg-lime-text" aria-hidden />
          ) : null}
        </div>
        <Button
          variant={more ? "ink" : "outline"}
          size="icon"
          className="size-11"
          onClick={() => setMore((m) => !m)}
          aria-expanded={more}
          aria-label="Filters"
        >
          <SlidersHorizontal />
        </Button>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0">
        {SORTS.map((s) => (
          <button
            key={s.value}
            type="button"
            onClick={() => update({ sort: s.value === "active" ? null : s.value })}
            aria-pressed={sort === s.value}
            className={cn(
              "h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-all active:scale-95",
              sort === s.value ? "bg-ink text-bg" : "bg-surface-2 text-ink-2 hover:text-ink",
            )}
          >
            {s.label}
          </button>
        ))}
        {active ? (
          <button
            type="button"
            onClick={() => {
              setQ("");
              update({ q: null, genre: null, role: null, open: null });
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-coral"
          >
            <X className="size-3.5" /> Clear
          </button>
        ) : null}
      </div>
      {more ? (
        <div className="grid animate-rise gap-3 rounded-2xl border border-line bg-surface p-3 sm:grid-cols-3 sm:items-center">
          <Select value={params.get("genre") ?? ""} onChange={(e) => update({ genre: e.target.value || null })} aria-label="Genre">
            <option value="">All genres</option>
            {genres.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
          <Select value={params.get("role") ?? ""} onChange={(e) => update({ role: e.target.value || null })} aria-label="Needs role">
            <option value="">Any open role</option>
            {MUSICAL_ROLES.map((r) => (
              <option key={r} value={r}>
                Needs a {ROLE_LABELS[r].toLowerCase()}
              </option>
            ))}
          </Select>
          <label className="flex h-11 cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-2 px-3.5 text-sm font-medium">
            Recruiting only
            <Switch checked={params.get("open") === "1"} onCheckedChange={(v) => update({ open: v ? "1" : null })} aria-label="Recruiting only" />
          </label>
        </div>
      ) : null}
    </div>
  );
}
