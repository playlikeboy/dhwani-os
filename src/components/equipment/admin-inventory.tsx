"use client";
import * as React from "react";
import { ArchiveRestore, Archive, Check, ClipboardList, PackageCheck, PackageOpen, Pencil, Plus, Wrench, X } from "lucide-react";
import { Avatar, Badge, Card, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Field, Input, Segmented, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import {
  addMaintenanceAction,
  createEquipmentAction,
  decideEquipmentRequestAction,
  markIssuedAction,
  markReturnedAction,
  retireEquipmentAction,
  updateEquipmentAction,
} from "@/server/actions/equipment";
import { formatDateTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/events/use-action";
import { AvailabilityMeter } from "./availability-meter";
import { GearArt } from "./gear-art";
import { ItemPhotoButton } from "./item-photo";
import { SetStatusButton } from "./repair-controls";
import type { GearStatus } from "./status";
import { StatusPill } from "./status-light";
import {
  CONDITIONS,
  CONDITION_LABEL,
  CONDITION_TONE,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CATEGORY_LABELS,
  REQUEST_STATUS_TONE,
  type Condition,
  type EquipmentCategory,
} from "./labels";

export type AdminItem = {
  id: string;
  name: string;
  category: EquipmentCategory;
  brand: string | null;
  imageUrl: string | null;
  quantity: number;
  available: number;
  condition: Condition;
  storageLocation: string | null;
  notes: string | null;
  isActive: boolean;
  status: GearStatus;
  maintenance: Array<{ id: string; description: string; conditionAfter: Condition | null; performedAt: string; recordedByName: string }>;
};
export type AdminRequest = {
  id: string;
  equipmentName: string;
  equipmentCategory: string;
  userName: string;
  userImage: string | null;
  quantity: number;
  status: string;
  note: string | null;
  bookingTitle: string | null;
  bookingStartsAt: string | null;
  createdAt: string;
};

function ItemForm({ item, onDone }: { item?: AdminItem; onDone: () => void }) {
  const { exec, pending } = useAction();
  const [v, setV] = React.useState({
    name: item?.name ?? "",
    category: item?.category ?? ("guitar" as EquipmentCategory),
    brand: item?.brand ?? "",
    imageUrl: item?.imageUrl ?? "",
    quantity: String(item?.quantity ?? 1),
    condition: item?.condition ?? ("good" as Condition),
    storageLocation: item?.storageLocation ?? "",
    notes: item?.notes ?? "",
  });
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));
  const save = async () => {
    const payload = {
      name: v.name,
      category: v.category,
      brand: v.brand || null,
      imageUrl: v.imageUrl || null,
      quantity: Number(v.quantity),
      condition: v.condition,
      storageLocation: v.storageLocation || null,
      notes: v.notes || null,
    };
    const r = item
      ? await exec("save", () => updateEquipmentAction({ equipmentId: item.id, ...payload }))
      : await exec("save", () => createEquipmentAction(payload), { sound: "strum" });
    if (r.ok) onDone();
  };
  return (
    <div className="space-y-4">
      <Field label="Name">
        <Input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={120} placeholder="Fender Stratocaster" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category">
          <Select value={v.category} onChange={(e) => set("category", e.target.value as EquipmentCategory)}>
            {EQUIPMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {EQUIPMENT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Brand" optional>
          <Input value={v.brand} onChange={(e) => set("brand", e.target.value)} maxLength={80} />
        </Field>
        <Field label="Quantity">
          <Input type="number" inputMode="numeric" min={0} value={v.quantity} onChange={(e) => set("quantity", e.target.value)} />
        </Field>
        <Field label="Condition">
          <Select value={v.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Storage location" optional>
        <Input value={v.storageLocation} onChange={(e) => set("storageLocation", e.target.value)} placeholder="Rack B, shelf 2" />
      </Field>
      <Field label="Image URL" optional hint="https:// link to a photo">
        <Input value={v.imageUrl} onChange={(e) => set("imageUrl", e.target.value)} inputMode="url" />
      </Field>
      <Field label="Notes" optional>
        <Textarea value={v.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
      </Field>
      <Button className="w-full" size="lg" loading={pending === "save"} onClick={save} data-sound="off">
        {item ? "Save item" : "Add to inventory"}
      </Button>
    </div>
  );
}

function MaintenanceModal({ item, onClose }: { item: AdminItem; onClose: () => void }) {
  const { exec, pending } = useAction();
  const [desc, setDesc] = React.useState("");
  const [cond, setCond] = React.useState<Condition | "">("");
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Maintenance · ${item.name}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            loading={pending === "m"}
            disabled={desc.trim().length < 3}
            onClick={async () => {
              const r = await exec("m", () => addMaintenanceAction({ equipmentId: item.id, description: desc, conditionAfter: cond || null }));
              if (r.ok) onClose();
            }}
          >
            <Wrench /> Log maintenance
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="What was done?">
          <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Restrung with 10s, adjusted truss rod" />
        </Field>
        <Field label="Condition after" optional>
          <Select value={cond} onChange={(e) => setCond(e.target.value as Condition | "")}>
            <option value="">Unchanged ({CONDITION_LABEL[item.condition]})</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <div>
          <p className="label-mono mb-2">History</p>
          {item.maintenance.length === 0 ? (
            <p className="text-sm text-ink-3">No maintenance logged yet.</p>
          ) : (
            <ol className="relative space-y-3 border-l border-line pl-4">
              {item.maintenance.map((m) => (
                <li key={m.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-lime" />
                  <p className="text-sm">{m.description}</p>
                  <p className="text-xs text-ink-3">
                    {formatDateTime(new Date(m.performedAt))} · {m.recordedByName}
                    {m.conditionAfter ? ` · → ${CONDITION_LABEL[m.conditionAfter]}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Modal>
  );
}

function RequestsQueue({ requests }: { requests: AdminRequest[] }) {
  const { exec, pending } = useAction();
  const [filter, setFilter] = React.useState<"open" | "done">("open");
  const shown = requests.filter((r) =>
    filter === "open" ? ["pending", "approved", "issued"].includes(r.status) : !["pending", "approved", "issued"].includes(r.status),
  );
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="label-mono">Requests</p>
          <h2 className="text-xl font-semibold">Requests queue</h2>
        </div>
        <Segmented
          aria-label="Request filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "open", label: "Open" },
            { value: "done", label: "Closed" },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState art={<ClipboardList className="size-10" />} title="Queue clear" className="py-6" />
      ) : (
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id} className="rounded-2xl border border-line p-3">
              <div className="flex items-start gap-3">
                <Avatar name={r.userName} src={r.userImage} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <b>{r.userName}</b> · {r.quantity}× {r.equipmentName}
                  </p>
                  <p className="text-xs text-ink-3">
                    {r.bookingTitle && r.bookingStartsAt ? `For ${r.bookingTitle} · ${formatDateTime(new Date(r.bookingStartsAt))} · ` : ""}
                    {relativeTime(new Date(r.createdAt))}
                  </p>
                  {r.note ? <p className="mt-1 text-xs italic text-ink-2">“{r.note}”</p> : null}
                </div>
                <Badge tone={REQUEST_STATUS_TONE[r.status] ?? "neutral"} className="capitalize">
                  {r.status}
                </Badge>
              </div>
              <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                {r.status === "pending" ? (
                  <>
                    <Button size="sm" variant="ghost" loading={pending === `rej-${r.id}`} onClick={() => exec(`rej-${r.id}`, () => decideEquipmentRequestAction(r.id, "reject"), { success: "Rejected" })}>
                      <X /> Reject
                    </Button>
                    <Button size="sm" loading={pending === `ok-${r.id}`} onClick={() => exec(`ok-${r.id}`, () => decideEquipmentRequestAction(r.id, "approve"), { success: "Approved" })}>
                      <Check /> Approve
                    </Button>
                  </>
                ) : null}
                {r.status === "approved" ? (
                  <Button size="sm" variant="secondary" loading={pending === `iss-${r.id}`} onClick={() => exec(`iss-${r.id}`, () => markIssuedAction(r.id))}>
                    <PackageOpen /> Hand over
                  </Button>
                ) : null}
                {r.status === "issued" ? (
                  <Button size="sm" variant="secondary" loading={pending === `ret-${r.id}`} onClick={() => exec(`ret-${r.id}`, () => markReturnedAction(r.id))}>
                    <PackageCheck /> Mark returned
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function AdminInventory({ items, requests }: { items: AdminItem[]; requests: AdminRequest[] }) {
  const { exec } = useAction();
  const [adding, setAdding] = React.useState(false);
  const [editing, setEditing] = React.useState<AdminItem | null>(null);
  const [maint, setMaint] = React.useState<AdminItem | null>(null);
  const [showRetired, setShowRetired] = React.useState(false);
  const shown = items.filter((i) => showRetired || i.isActive);
  const attention = items.filter(
    (i) => i.isActive && (i.status === "damaged" || i.status === "under_repair" || i.condition === "needs_repair" || i.condition === "out_of_service"),
  ).length;
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Modal
            open={adding}
            onOpenChange={setAdding}
            title="Add equipment"
            trigger={
              <Button data-sound="strum">
                <Plus /> Add item
              </Button>
            }
          >
            <ItemForm onDone={() => setAdding(false)} />
          </Modal>
          <Button variant="ghost" size="sm" onClick={() => setShowRetired((x) => !x)}>
            {showRetired ? "Hide retired" : "Show retired"}
          </Button>
          {attention > 0 ? <Badge tone="amber">{attention} need attention</Badge> : null}
        </div>
        {shown.length === 0 ? (
          <EmptyState art={<GearArt category="other" className="size-12" />} title="Inventory is empty" description="Add the club’s instruments and gear." className="card" />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {shown.map((i) => (
              <li key={i.id} className={cn("card flex flex-col gap-3 p-4", !i.isActive && "opacity-60")}>
                <div className="flex items-start gap-3">
                  <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2 text-lime-text">
                    {i.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <GearArt category={i.category} className="size-6" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{i.name}</p>
                    <p className="truncate text-xs text-ink-3">
                      {EQUIPMENT_CATEGORY_LABELS[i.category]}
                      {i.brand ? ` · ${i.brand}` : ""}
                      {i.storageLocation ? ` · ${i.storageLocation}` : ""}
                    </p>
                  </div>
                  {i.isActive ? <Badge tone={CONDITION_TONE[i.condition]}>{CONDITION_LABEL[i.condition]}</Badge> : <Badge>Retired</Badge>}
                </div>
                {i.isActive ? <StatusPill status={i.status} className="self-start" /> : null}
                <AvailabilityMeter available={i.available} total={i.quantity} />
                <div className="flex flex-wrap gap-1">
                  <ItemPhotoButton equipmentId={i.id} hasPhoto={Boolean(i.imageUrl?.startsWith("/api/uploads/"))} />
                  {i.isActive ? <SetStatusButton equipmentId={i.id} current={i.status} /> : null}
                  <Button variant="ghost" size="sm" onClick={() => setEditing(i)}>
                    <Pencil /> Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setMaint(i)}>
                    <Wrench /> Maintenance{i.maintenance.length ? ` (${i.maintenance.length})` : ""}
                  </Button>
                  {i.isActive ? (
                    <ConfirmDialog
                      trigger={
                        <Button variant="ghost" size="sm" className="text-danger">
                          <Archive /> Retire
                        </Button>
                      }
                      title={`Retire ${i.name}?`}
                      description="It leaves the catalogue. History is kept and you can restore it."
                      confirmLabel="Retire"
                      tone="danger"
                      onConfirm={async () => (await exec(`ret-${i.id}`, () => retireEquipmentAction(i.id))).ok}
                    />
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => exec(`res-${i.id}`, () => retireEquipmentAction(i.id, true))}>
                      <ArchiveRestore /> Restore
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="xl:sticky xl:top-6 xl:self-start">
        <RequestsQueue requests={requests} />
      </div>
      {editing ? (
        <Modal open onOpenChange={(o) => !o && setEditing(null)} title={`Edit ${editing.name}`}>
          <ItemForm item={editing} onDone={() => setEditing(null)} />
        </Modal>
      ) : null}
      {maint ? <MaintenanceModal item={maint} onClose={() => setMaint(null)} /> : null}
    </div>
  );
}
