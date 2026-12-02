"use client";
import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock3, Loader2, MailX, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/primitives";
import { retryFailedEmailsAction } from "@/server/actions/email-log";
import { cn } from "@/lib/utils";
import { useAdminAction } from "./use-admin-action";

export type EmailLogRow = {
  id: string;
  toEmail: string;
  subject: string;
  template: string;
  status: "queued" | "sending" | "sent" | "failed" | "skipped";
  attempts: number;
  lastError: string | null;
  campaign: boolean;
  createdAt: string;
  sentAt: string | null;
  nextAttemptAt: string;
  createdLabel: string;
  sentLabel: string | null;
  nextLabel: string;
};

const STATUS: Record<EmailLogRow["status"], { tone: BadgeTone; label: string; icon: React.ReactNode }> = {
  queued: { tone: "amber", label: "Queued", icon: <Clock3 className="size-3" /> },
  sending: { tone: "sage", label: "Sending", icon: <Loader2 className="size-3 animate-spin" /> },
  sent: { tone: "lime", label: "Sent", icon: <CheckCircle2 className="size-3" /> },
  failed: { tone: "danger", label: "Failed", icon: <AlertTriangle className="size-3" /> },
  skipped: { tone: "neutral", label: "Not sent", icon: <MailX className="size-3" /> },
};

export function RetryAllButton({ count, disabled }: { count: number; disabled?: boolean }) {
  const { exec, pending } = useAdminAction();
  if (count === 0) return null;
  return (
    <Button
      variant="outline"
      onClick={() => exec("all", () => retryFailedEmailsAction({ all: true }), { success: `Re-queued failed emails` })}
      loading={pending === "all"}
      disabled={disabled}
      title={disabled ? "Configure email delivery first" : undefined}
    >
      <RotateCcw className="size-4" /> Retry {count} failed
    </Button>
  );
}

export function EmailLogList({ rows, canRetry }: { rows: EmailLogRow[]; canRetry: boolean }) {
  const { exec, pending } = useAdminAction();
  const [open, setOpen] = React.useState<string | null>(null);
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => {
        const s = STATUS[r.status];
        const retryable = r.status === "failed" || r.status === "skipped";
        return (
          <li key={r.id} className="px-3 py-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={s.tone} className="gap-1">
                    {s.icon}
                    {s.label}
                  </Badge>
                  <span className="label-mono">{r.campaign ? "campaign" : r.template}</span>
                  {r.attempts > 1 ? <span className="text-xs text-ink-3">{r.attempts} attempts</span> : null}
                </div>
                <p className="mt-1 truncate text-sm font-semibold">{r.subject}</p>
                <p className="truncate text-xs text-ink-3">
                  to {r.toEmail} · queued {r.createdLabel}
                  {r.sentLabel ? ` · delivered ${r.sentLabel}` : ""}
                  {r.status === "queued" && r.attempts > 0 ? ` · next try ${r.nextLabel}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {r.lastError ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-ink-3 underline underline-offset-4 hover:text-ink"
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                    aria-expanded={open === r.id}
                  >
                    {open === r.id ? "Hide error" : "Error"}
                  </button>
                ) : null}
                {retryable ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!canRetry}
                    loading={pending === r.id}
                    onClick={() => exec(r.id, () => retryFailedEmailsAction({ ids: [r.id] }), { success: "Re-queued" })}
                  >
                    <RotateCcw className="size-3.5" /> Retry
                  </Button>
                ) : null}
              </div>
            </div>
            {open === r.id && r.lastError ? (
              <pre
                className={cn(
                  "mt-2 overflow-x-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-mono text-xs text-ink-2",
                  r.status === "failed" && "border border-danger/30",
                )}
              >
                {r.lastError}
              </pre>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
