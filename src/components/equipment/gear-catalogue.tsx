"use client";
import * as React from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, MapPin, PackagePlus, Search, ShieldCheck } from "lucide-react";
import type { EquipmentItem } from "@/server/services/equipment";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { requestEquipmentAction } from "@/server/actions/equipment";
import { formatDateTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/events/use-action";
import { AvailabilityMeter } from "./availability-meter";
import { GearArt } from "./gear-art";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS } from "./labels";
import { ReportIssueSheet } from "./report-issue";
import { GEAR_STATUSES, REPAIR_META, SEVERITY_META, STATUS_META, type GearStatus, type RepairStatus, type Severity } from "./status";
import { StatusLight, StatusPill } from "./status-light";

export type BookingOption = { id: string; title: string; startsAt: string };

function RequestModal({
  item,
  bookings,
  open,
  onOpenChange,
}: {
  item: EquipmentItem;
  bookings: BookingOption[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { exec, pending } = useAction();
  const [qty, setQty] = React.useState(1);
  const [bookingId, setBookingId] = React.useState("");
  const [note, setNote] = React.useState("");
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`Request ${item.name}`}
      description="The gear team approves requests and hands items out in the room."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            loading={pending === "req"}
            data-sound="off"
            onClick={async () => {
              const r = await exec("req", () =>
                requestEquipmentAction({ equipmentId: item.id, quantity: qty, bookingId: bookingId || null, note: note || null }),
              );
              if (r.ok) onOpenChange(false);
            }}
          >
            Send request
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Quantity" hint={`${item.available} available right now`}>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="icon" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Fewer">
              −
            </Button>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={item.available}
              value={qty}
              onChange={(e) => setQty(Math.max(1, Math.min(item.available, Number(e.target.value) || 1)))}
              className="w-20 text-center"
            />
            <Button variant="secondary" size="icon" onClick={() => setQty((q) => Math.min(item.available, q + 1))} aria-label="More">
              +
            </Button>
          </div>
        </Field>
        <Field label="For which session?" optional hint="Link it to one of your upcoming bookings.">
          <Select value={bookingId} onChange={(e) => setBookingId(e.target.value)}>
            <option value="">Not tied to a booking</option>
            {bookings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title} · {formatDateTime(new Date(b.startsAt))}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Note" optional>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Need it tuned to drop D, please 🙏" />
        </Field>
      </div>
    </Modal>
  );
}

export type OpenIssue = {
  severity: Severity;
  status: RepairStatus;
  description: string;
  reporterName: string;
  createdAt: string;
  openCount: number;
  photoCount: number;
};

export function GearCatalogue({
  items,
  bookings,
  issues = {},
}: {
  items: EquipmentItem[];
  bookings: BookingOption[];
  issues?: Record<string, OpenIssue>;
}) {
  const [cat, setCat] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<GearStatus | null>(null);
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState<EquipmentItem | null>(null);
  const [reportFor, setReportFor] = React.useState<string | null>(null);
  const present = new Set(items.map((i) => i.category));
  const counts = GEAR_STATUSES.reduce(
    (acc, s) => ({ ...acc, [s]: items.filter((i) => i.status === s).length }),
    {} as Record<GearStatus, number>,
  );
  const shown = items.filter(
    (i) =>
      (!cat || i.category === cat) &&
      (!status || i.status === status) &&
      (!q || `${i.name} ${i.brand ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  // Broken things first so nobody misses them.
  const order: Record<GearStatus, number> = { damaged: 0, under_repair: 1, unknown: 2, working: 3 };
  shown.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  const reportable = items.map((i) => ({ id: i.id, name: i.name, category: i.category }));

  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {GEAR_STATUSES.map((s) => {
          const m = STATUS_META[s];
          const on = status === s;
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              onClick={() => setStatus(on ? null : s)}
              className={cn(
                "card flex items-center gap-3 p-3 text-left transition-all active:scale-[0.98]",
                on ? cn("ring-2", m.ring) : "hover:-translate-y-0.5",
              )}
            >
              <StatusLight status={s} size="lg" />
              <span className="min-w-0">
                <span className={cn("block font-display text-2xl font-semibold leading-none tabular-nums", counts[s] && s === "damaged" ? m.text : "")}>
                  {counts[s]}
                </span>
                <span className="block truncate text-xs text-ink-3">{m.short === "OK" ? "Working" : m.short === "Repair" ? "Under repair" : m.short === "Unknown" ? "Not verified" : "Damaged"}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="mb-5 space-y-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guitars, mics, cables…" className="pl-10" aria-label="Search gear" />
        </label>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0">
          {[null, ...EQUIPMENT_CATEGORIES.filter((c) => present.has(c))].map((c) => (
            <button
              key={c ?? "all"}
              type="button"
              aria-pressed={cat === c}
              onClick={() => setCat(c)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-all active:scale-95",
                cat === c ? "bg-ink text-bg" : "border border-line-strong/70 text-ink-2 hover:text-ink",
              )}
            >
              {c ? <GearArt category={c} className="size-4" /> : null}
              {c ? EQUIPMENT_CATEGORY_LABELS[c as keyof typeof EQUIPMENT_CATEGORY_LABELS] : "All gear"}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          art={<GearArt category="other" className="size-14" />}
          title={items.length === 0 ? "No gear listed yet" : "No gear matches"}
          description={items.length === 0 ? "Admins add instruments and cables from the inventory page." : "Try another category, status or search."}
          className="card"
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((item) => {
            const issue = issues[item.id];
            const meta = STATUS_META[item.status];
            const bad = item.status === "damaged";
            return (
              <li
                key={item.id}
                className={cn(
                  "group card relative flex flex-col gap-3 overflow-hidden p-4 transition-transform duration-300 hover:-translate-y-0.5",
                  bad && "ring-1 ring-danger/40",
                )}
              >
                <span aria-hidden className={cn("absolute inset-y-0 left-0 w-1", meta.dot)} />
                <Link href={`/equipment/${item.id}`} className="flex items-start gap-3 after:absolute after:inset-0 after:content-['']" aria-label={`${item.name} — ${meta.label}`}>
                  <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-2 text-lime-text">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <GearArt category={item.category} className="size-7" />
                    )}
                    <StatusLight status={item.status} size="sm" className="absolute right-1 top-1" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{item.name}</p>
                    <p className="truncate text-xs text-ink-3">
                      {EQUIPMENT_CATEGORY_LABELS[item.category]}
                      {item.brand ? ` · ${item.brand}` : ""}
                    </p>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={item.status} />
                  {item.status === "working" && item.lastVerifiedAt ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-ink-3">
                      <ShieldCheck className="size-3" /> checked {relativeTime(new Date(item.lastVerifiedAt))}
                    </span>
                  ) : null}
                </div>
                {issue ? (
                  <div className={cn("rounded-xl px-3 py-2 text-xs", bad ? "bg-danger/10" : "bg-surface-2")}>
                    <p className="flex flex-wrap items-center gap-1.5 font-medium">
                      <Badge tone={SEVERITY_META[issue.severity].tone}>{SEVERITY_META[issue.severity].label}</Badge>
                      <span className="text-ink-3">{REPAIR_META[issue.status].label}</span>
                      {issue.openCount > 1 ? <span className="text-ink-3">· +{issue.openCount - 1} more</span> : null}
                    </p>
                    <p className="mt-1 line-clamp-2 text-ink-2">“{issue.description}”</p>
                    <p className="mt-1 text-[11px] text-ink-3">
                      {issue.reporterName} · {relativeTime(new Date(issue.createdAt))}
                    </p>
                  </div>
                ) : null}
                {item.available !== item.quantity || item.quantity > 1 ? <AvailabilityMeter available={item.available} total={item.quantity} /> : null}
                {item.storageLocation ? (
                  <p className="flex items-center gap-1 text-xs text-ink-3">
                    <MapPin className="size-3" /> {item.storageLocation}
                  </p>
                ) : null}
                <div className="relative z-10 mt-auto flex gap-2">
                  <Button
                    variant={item.requestable ? "secondary" : "ghost"}
                    size="sm"
                    disabled={!item.requestable}
                    onClick={() => setActive(item)}
                    className="flex-1"
                  >
                    <PackagePlus />
                    {item.requestable
                      ? "Request"
                      : item.status === "damaged"
                        ? "Do not use"
                        : item.status === "under_repair"
                          ? "In repair"
                          : item.condition === "out_of_service"
                            ? "Out of service"
                            : "All in use"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setReportFor(item.id)} aria-label={`Report an issue with ${item.name}`}>
                    <AlertTriangle /> Report
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {active ? (
        <RequestModal item={active} bookings={bookings} open={Boolean(active)} onOpenChange={(o) => !o && setActive(null)} />
      ) : null}
      <ReportIssueSheet items={reportable} open={reportFor !== null} onOpenChange={(o) => !o && setReportFor(null)} defaultItemId={reportFor} />
    </div>
  );
}
