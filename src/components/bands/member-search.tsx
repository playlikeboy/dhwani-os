"use client";
import * as React from "react";
import { Search, UserPlus } from "lucide-react";
import { RoleIcon } from "@/components/music/art";
import { Input } from "@/components/ui/form";
import { Avatar } from "@/components/ui/primitives";
import { ROLE_LABELS, type MusicalRole } from "@/lib/constants";
import type { ActionResult } from "@/server/errors";
import { cn } from "@/lib/utils";

export type MemberHit = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  primaryRole: MusicalRole | null;
  hasPendingRequest?: boolean;
};

/**
 * Accessible combobox that queries a server action as you type.
 * `exclude` hides people already picked.
 */
export function MemberSearch({
  search,
  onPick,
  exclude = [],
  placeholder = "Search club members by name…",
  label = "Search members",
}: {
  search: (q: string) => Promise<ActionResult<MemberHit[]>>;
  onPick: (m: MemberHit) => void;
  exclude?: string[];
  placeholder?: string;
  label?: string;
}) {
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<MemberHit[]>([]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const listId = React.useId();
  const seq = React.useRef(0);

  React.useEffect(() => {
    if (!open) return;
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await search(q);
        if (id !== seq.current) return;
        if (res.ok) {
          setHits(res.data);
          setError(null);
        } else setError(res.error);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q, open, search]);

  const visible = hits.filter((h) => !exclude.includes(h.userId));
  const pick = (m: MemberHit) => {
    onPick(m);
    setQ("");
    setActive(0);
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-3.5 size-4 text-ink-3" />
      <Input
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && visible[active] ? `${listId}-${visible[active].userId}` : undefined}
        value={q}
        placeholder={placeholder}
        className="pl-10"
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, visible.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && visible[active]) {
            e.preventDefault();
            pick(visible[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-2xl"
        >
          {loading && visible.length === 0 ? (
            <li className="px-3 py-3 text-sm text-ink-3">Searching…</li>
          ) : error ? (
            <li className="px-3 py-3 text-sm text-danger">{error}</li>
          ) : visible.length === 0 ? (
            <li className="px-3 py-3 text-sm text-ink-3">No matching active members.</li>
          ) : (
            visible.map((m, i) => (
              <li
                key={m.userId}
                id={`${listId}-${m.userId}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(m)}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 text-sm",
                  i === active && "bg-surface-2",
                )}
              >
                <Avatar name={m.displayName} src={m.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{m.displayName}</span>
                  {m.primaryRole ? (
                    <span className="flex items-center gap-1 text-xs text-ink-3">
                      <RoleIcon role={m.primaryRole} className="size-3" animate={false} /> {ROLE_LABELS[m.primaryRole]}
                      {m.hasPendingRequest ? <span className="text-lime-text"> · asked to join</span> : null}
                    </span>
                  ) : null}
                </span>
                <UserPlus className="size-4 text-ink-3" />
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
