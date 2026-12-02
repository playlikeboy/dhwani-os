"use client";
import * as React from "react";
import { MapPin, PackagePlus, Search } from "lucide-react";
import type { EquipmentItem } from "@/server/services/equipment";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { requestEquipmentAction } from "@/server/actions/equipment";
import { formatDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/events/use-action";
import { AvailabilityMeter } from "./availability-meter";
import { GearArt } from "./gear-art";
import { CONDITION_LABEL, CONDITION_TONE, EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS } from "./labels";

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

export function GearCatalogue({ items, bookings }: { items: EquipmentItem[]; bookings: BookingOption[] }) {
  const [cat, setCat] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState<EquipmentItem | null>(null);
  const present = new Set(items.map((i) => i.category));
  const shown = items.filter(
    (i) =>
      (!cat || i.category === cat) &&
      (!q || `${i.name} ${i.brand ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  return (
    <div>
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
        <EmptyState art={<GearArt category="other" className="size-14" />} title="No gear matches" description="Try another category or search." className="card" />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id} className="group card flex flex-col gap-3 p-4 transition-transform duration-300 hover:-translate-y-0.5">
              <div className="flex items-start gap-3">
                <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-surface-2 text-lime-text">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
                  ) : (
                    <GearArt category={item.category} className="size-7" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{item.name}</p>
                  <p className="truncate text-xs text-ink-3">
                    {EQUIPMENT_CATEGORY_LABELS[item.category]}
                    {item.brand ? ` · ${item.brand}` : ""}
                  </p>
                </div>
                <Badge tone={CONDITION_TONE[item.condition]}>{CONDITION_LABEL[item.condition]}</Badge>
              </div>
              <AvailabilityMeter available={item.available} total={item.quantity} />
              {item.storageLocation ? (
                <p className="flex items-center gap-1 text-xs text-ink-3">
                  <MapPin className="size-3" /> {item.storageLocation}
                </p>
              ) : null}
              <Button
                variant={item.requestable ? "secondary" : "ghost"}
                size="sm"
                disabled={!item.requestable}
                onClick={() => setActive(item)}
                className="mt-auto"
              >
                <PackagePlus /> {item.requestable ? "Request" : item.condition === "out_of_service" ? "Out of service" : "All in use"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {active ? (
        <RequestModal item={active} bookings={bookings} open={Boolean(active)} onOpenChange={(o) => !o && setActive(null)} />
      ) : null}
    </div>
  );
}
