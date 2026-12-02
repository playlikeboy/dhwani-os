"use client";
import * as React from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { setEquipmentImageAction } from "@/server/actions/equipment";
import { useAction } from "@/components/events/use-action";
import { PhotoPicker } from "./photo-picker";

/** Upload the catalogue photo for an inventory item. */
export function ItemPhotoButton({ equipmentId, hasPhoto }: { equipmentId: string; hasPhoto: boolean }) {
  const { exec, pending } = useAction();
  const [open, setOpen] = React.useState(false);
  const [ids, setIds] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <ImagePlus /> Photo
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        size="sm"
        title="Item photo"
        description="Shown on the gear board so members recognise the item."
        footer={
          <>
            {hasPhoto ? (
              <Button
                variant="ghost"
                className="text-danger sm:mr-auto"
                loading={pending === "rm"}
                onClick={async () => (await exec("rm", () => setEquipmentImageAction({ equipmentId, uploadId: null }))).ok && setOpen(false)}
              >
                Remove photo
              </Button>
            ) : null}
            <Button
              disabled={busy || ids.length === 0}
              loading={pending === "save"}
              onClick={async () => (await exec("save", () => setEquipmentImageAction({ equipmentId, uploadId: ids[0] }))).ok && setOpen(false)}
            >
              Save photo
            </Button>
          </>
        }
      >
        <PhotoPicker purpose="equipment" max={1} onChange={setIds} onBusyChange={setBusy} label="Choose photo" />
      </Modal>
    </>
  );
}
