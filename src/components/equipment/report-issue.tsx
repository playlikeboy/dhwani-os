"use client";
import * as React from "react";
import { AlertTriangle, PackageSearch, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { SuccessBurst } from "@/components/music/art";
import { reportIssueAction } from "@/server/actions/equipment";
import { useAction } from "@/components/events/use-action";
import { cn } from "@/lib/utils";
import { EQUIPMENT_CATEGORY_LABELS } from "./labels";
import { PhotoPicker } from "./photo-picker";
import { SEVERITIES, SEVERITY_META, type Severity } from "./status";

export type ReportableItem = { id: string; name: string; category: string };

export function ReportIssueSheet({
  items,
  open,
  onOpenChange,
  defaultItemId,
}: {
  items: ReportableItem[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaultItemId?: string | null;
}) {
  const { exec, pending } = useAction();
  const [itemId, setItemId] = React.useState(defaultItemId ?? "");
  const [unlisted, setUnlisted] = React.useState(false);
  const [unlistedName, setUnlistedName] = React.useState("");
  const [severity, setSeverity] = React.useState<Severity | null>(null);
  const [description, setDescription] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [photoIds, setPhotoIds] = React.useState<string[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (open) {
      setItemId(defaultItemId ?? "");
      setUnlisted(false);
      setUnlistedName("");
      setSeverity(null);
      setDescription("");
      setLocation("");
      setPhotoIds([]);
      setDone(false);
      setErrors({});
    }
  }, [open, defaultItemId]);

  const grouped = React.useMemo(() => {
    const m = new Map<string, ReportableItem[]>();
    for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  }, [items]);

  const submit = async () => {
    const errs: Record<string, string> = {};
    if (!unlisted && !itemId) errs.item = "Pick the item";
    if (unlisted && unlistedName.trim().length < 2) errs.item = "Name the item";
    if (!severity) errs.severity = "How bad is it?";
    if (description.trim().length < 5) errs.description = "Describe what's wrong";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const r = await exec(
      "report",
      () =>
        reportIssueAction({
          equipmentId: unlisted ? null : itemId,
          unlistedName: unlisted ? unlistedName : null,
          severity,
          description,
          location: location || null,
          photoIds,
        }),
      { success: false, sound: "success" },
    );
    if (r.ok) setDone(true);
  };

  if (done) {
    return (
      <Modal open={open} onOpenChange={onOpenChange} title="Report sent" size="sm">
        <div className="flex flex-col items-center gap-3 pb-4 text-center">
          <SuccessBurst className="size-24" />
          <p className="text-lg font-semibold">Thanks for flagging it</p>
          <p className="text-sm text-ink-2">The repair team has been notified. Everyone can now see the status on the gear board.</p>
          <Button className="mt-2" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Report an issue"
      description="Help the next person: tell the club what's broken before someone plugs it in."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={pending === "report"} disabled={uploading} data-sound="off">
            <Wrench /> {uploading ? "Uploading photos…" : "Send report"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Which item?" error={errors.item}>
          {unlisted ? (
            <Input value={unlistedName} onChange={(e) => setUnlistedName(e.target.value)} placeholder="e.g. Blue XLR cable, 9V adapter" maxLength={80} autoFocus />
          ) : (
            <Select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Select equipment…</option>
              {grouped.map(([cat, list]) => (
                <optgroup key={cat} label={EQUIPMENT_CATEGORY_LABELS[cat as keyof typeof EQUIPMENT_CATEGORY_LABELS] ?? cat}>
                  {list.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <button
          type="button"
          onClick={() => setUnlisted((u) => !u)}
          className="-mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-lime-text underline-offset-4 hover:underline"
        >
          <PackageSearch className="size-3.5" />
          {unlisted ? "Pick from the inventory instead" : "Item not in the list?"}
        </button>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">
            How bad is it? {errors.severity ? <span className="ml-1 text-xs text-danger">{errors.severity}</span> : null}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {SEVERITIES.map((s) => {
              const m = SEVERITY_META[s];
              const active = severity === s;
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSeverity(s)}
                  className={cn(
                    "flex flex-col items-start gap-0.5 rounded-2xl border p-3 text-left transition-all active:scale-[0.98]",
                    active
                      ? s === "safety"
                        ? "border-danger bg-danger/10 ring-2 ring-danger/30"
                        : "border-lime bg-lime/10 ring-2 ring-lime/30"
                      : "border-line hover:border-line-strong",
                  )}
                >
                  <span className={cn("flex items-center gap-1.5 text-sm font-semibold", s === "safety" && "text-danger")}>
                    {s === "safety" ? <AlertTriangle className="size-4" /> : null}
                    {m.label}
                  </span>
                  <span className="text-xs text-ink-3">{m.hint}</span>
                </button>
              );
            })}
          </div>
          {severity === "safety" ? (
            <p className="mt-2 rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">
              Unplug it if it's safe to do so. Admins get an urgent alert and every member is told not to use it.
            </p>
          ) : null}
        </fieldset>

        <Field label="What's wrong?" error={errors.description}>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="Crackles at higher volume, left channel cuts out when the cable moves…"
          />
        </Field>
        <Field label="Where is it?" optional>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="Music room, near the drum kit" />
        </Field>
        <Field label="Photos" optional hint="Up to 6. They're compressed before upload.">
          <PhotoPicker purpose="equipment_report" onChange={setPhotoIds} onBusyChange={setUploading} label="Add photos" />
        </Field>
      </div>
    </Modal>
  );
}

/** Prominent trigger used in page headers. */
export function ReportIssueButton({ items, defaultItemId, variant = "coral", size = "md", label = "Report an issue" }: {
  items: ReportableItem[];
  defaultItemId?: string | null;
  variant?: "coral" | "secondary" | "outline" | "ghost";
  size?: "sm" | "md" | "lg";
  label?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)} data-sound="open">
        <AlertTriangle /> {label}
      </Button>
      <ReportIssueSheet items={items} open={open} onOpenChange={setOpen} defaultItemId={defaultItemId} />
    </>
  );
}
