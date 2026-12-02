"use client";
import * as React from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { play } from "@/lib/sound";
import { Button } from "./button";

/**
 * Responsive modal: a bottom sheet with a drag handle on phones, a centred dialog on
 * larger screens. Built on Radix Dialog (focus trap, escape, aria).
 */
export function Modal({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        play(o ? "open" : "close");
        onOpenChange?.(o);
      }}
    >
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out data-[state=open]:animate-[rise_.2s_ease-out]" />
        <Dialog.Content
          className={cn(
            "fixed z-50 flex max-h-[92dvh] flex-col border border-line bg-surface shadow-2xl focus:outline-none",
            // phone: bottom sheet
            "inset-x-0 bottom-0 rounded-t-[1.75rem] pb-safe data-[state=open]:animate-[sheet-up_.32s_cubic-bezier(.16,1,.3,1)]",
            // desktop: centred
            "sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[1.5rem] sm:pb-0 sm:data-[state=open]:animate-[modal-in_.24s_cubic-bezier(.16,1,.3,1)]",
            size === "sm" && "sm:max-w-sm",
            size === "md" && "sm:max-w-lg",
            size === "lg" && "sm:max-w-2xl",
          )}
        >
          <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4 sm:px-6 sm:pt-6">
            <div className="min-w-0">
              <Dialog.Title className="font-display text-xl font-semibold leading-tight">{title}</Dialog.Title>
              {description ? (
                <Dialog.Description className="mt-1 text-sm text-ink-2">{description}</Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Close" data-sound="off" className="-mr-1.5 -mt-1">
                <X />
              </Button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3 sm:px-6">{children}</div>
          {footer ? (
            <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export const ModalClose = Dialog.Close;

/** Confirmation dialog with an optional required reason. */
export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Confirm",
  tone = "primary",
  reason,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger" | "coral";
  /** Ask for a reason. `required` blocks confirm until one is typed. */
  reason?: { label: string; required?: boolean; placeholder?: string };
  onConfirm: (reason: string) => Promise<boolean | void> | boolean | void;
}) {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const blocked = Boolean(reason?.required) && text.trim().length < 3;
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setText("");
      }}
      trigger={trigger}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
            Never mind
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : tone === "coral" ? "coral" : "primary"}
            loading={busy}
            disabled={blocked}
            onClick={async () => {
              setBusy(true);
              try {
                const ok = await onConfirm(text.trim());
                if (ok !== false) setOpen(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {reason ? (
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {reason.label}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={reason.placeholder}
            maxLength={300}
            className="min-h-20 w-full rounded-xl border border-line-strong/70 bg-surface px-3.5 py-2.5 font-normal focus:border-lime-text focus:outline-none focus:ring-4 focus:ring-lime/25"
          />
        </label>
      ) : null}
    </Modal>
  );
}
