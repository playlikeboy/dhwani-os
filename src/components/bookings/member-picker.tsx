"use client";
import * as React from "react";
import { Search, X } from "lucide-react";
import { Avatar, BatchBadge } from "@/components/ui/primitives";
import { searchBookableMembersAction } from "@/server/actions/bookings";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import { batchBadge, cn } from "@/lib/utils";

export type PickedMember = { userId: string; displayName: string; image: string | null };

/** Search-as-you-type picker over approved club members only. */
export function MemberPicker({
  value,
  onChange,
  max = 20,
  single,
  placeholder = "Add bandmates or friends…",
}: {
  value: PickedMember[];
  onChange: (v: PickedMember[]) => void;
  max?: number;
  single?: boolean;
  placeholder?: string;
}) {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [results, setResults] = React.useState<
    Array<PickedMember & { primaryRole: string | null; entryYear: number | null }>
  >([]);
  const [loading, setLoading] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      const res = await searchBookableMembersAction(q);
      if (!cancelled) {
        setResults(res.ok ? res.data : []);
        setLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, open]);
  const chosen = new Set(value.map((v) => v.userId));
  return (
    <div className="relative">
      {value.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {value.map((m) => (
            <span key={m.userId} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 py-1 pl-1 pr-2 text-sm">
              <Avatar name={m.displayName} src={m.image} size="xs" />
              {m.displayName}
              <button
                type="button"
                aria-label={`Remove ${m.displayName}`}
                className="rounded-full p-0.5 text-ink-3 hover:text-ink"
                onClick={() => onChange(value.filter((v) => v.userId !== m.userId))}
                data-sound="close"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {single && value.length > 0 ? null : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder={placeholder}
            disabled={value.length >= max}
            className="h-11 w-full rounded-xl border border-line-strong/70 bg-surface pl-10 pr-3.5 text-ink placeholder:text-ink-3 focus:border-lime-text focus:outline-none focus:ring-4 focus:ring-lime/25"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
          />
        </div>
      )}
      {open ? (
        <ul
          role="listbox"
          className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-2xl border border-line bg-surface p-1 shadow-2xl"
        >
          {loading && results.length === 0 ? <li className="px-3 py-2 text-sm text-ink-3">Searching…</li> : null}
          {!loading && results.length === 0 ? <li className="px-3 py-2 text-sm text-ink-3">No active members match.</li> : null}
          {results.map((r) => (
            <li key={r.userId}>
              <button
                type="button"
                role="option"
                aria-selected={chosen.has(r.userId)}
                disabled={chosen.has(r.userId)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(single ? [r] : [...value, { userId: r.userId, displayName: r.displayName, image: r.image }]);
                  setQ("");
                  if (single) setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-surface-2 disabled:opacity-40",
                )}
              >
                <Avatar name={r.displayName} src={r.image} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="truncate">{r.displayName}</span>
                    <BatchBadge value={batchBadge(r.entryYear)} />
                  </span>
                  {r.primaryRole ? (
                    <span className="text-xs text-ink-3">{ROLE_LABELS[r.primaryRole as MusicalRole] ?? r.primaryRole}</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
