"use client";
import * as React from "react";
import { Link2, PackagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { createEquipmentFromReportAction, linkReportAction } from "@/server/actions/equipment";
import { useAction } from "@/components/events/use-action";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_CATEGORY_LABELS } from "./labels";

/** For reports about gear not in the inventory: link to an item, or add it. */
export function LinkReportControls({
  reportId,
  unlistedName,
  items,
}: {
  reportId: string;
  unlistedName: string;
  items: Array<{ id: string; name: string }>;
}) {
  const { exec, pending } = useAction();
  const [mode, setMode] = React.useState<"link" | "create" | null>(null);
  const [itemId, setItemId] = React.useState("");
  const [name, setName] = React.useState(unlistedName);
  const [category, setCategory] = React.useState<string>("other");
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" onClick={() => setMode("link")}>
        <Link2 /> Link to item
      </Button>
      <Button size="sm" variant="secondary" onClick={() => setMode("create")}>
        <PackagePlus /> Add to inventory
      </Button>
      <Modal
        open={mode !== null}
        onOpenChange={(o) => !o && setMode(null)}
        size="sm"
        title={mode === "link" ? "Link to an inventory item" : "Add to inventory"}
        description={`Reported as “${unlistedName}”.`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode(null)}>
              Cancel
            </Button>
            <Button
              loading={pending === "go"}
              disabled={mode === "link" ? !itemId : name.trim().length < 2}
              onClick={async () => {
                const r =
                  mode === "link"
                    ? await exec("go", () => linkReportAction({ reportId, equipmentId: itemId }))
                    : await exec("go", () => createEquipmentFromReportAction({ reportId, name, category }));
                if (r.ok) setMode(null);
              }}
            >
              {mode === "link" ? "Link report" : "Add & link"}
            </Button>
          </>
        }
      >
        {mode === "link" ? (
          <Field label="Item">
            <Select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">Select…</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <div className="space-y-4">
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
            </Field>
            <Field label="Category">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {EQUIPMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EQUIPMENT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
