"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { History } from "lucide-react";
import type { KeyStatusView } from "@/server/services/keys";
import { Avatar, Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { formatDateTime, relativeTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ClaimKeysButton, TransferKeysButton } from "./key-actions";
import { ConfirmationBadge, KeyGlyph, STATUS_META, StatusDot } from "./key-visuals";

/**
 * The key status hero: who has the keys right now, since when, who handed them over,
 * and whether the handover is confirmed. Used on the dashboard and atop /keys.
 */
export function KeyStatusCard({
  status,
  me,
  variant = "full",
  canAct = true,
}: {
  status: KeyStatusView;
  me: string;
  variant?: "full" | "compact";
  canAct?: boolean;
}) {
  const meta = STATUS_META[status.status];
  const latest = status.latest;
  const holder = status.holder;
  const handedBy = latest && (latest.type === "handover" || latest.type === "offline_handover") ? latest.from : null;
  const k = { id: status.id, name: status.name, version: status.version, holder };
  return (
    <section
      aria-label={`${status.name} status`}
      className={cn(
        "relative overflow-hidden rounded-3xl border bg-stage text-stage-ink shadow-[0_30px_80px_-40px_rgb(0_0_0/0.6)]",
        status.status === "missing" ? "border-coral/60" : "border-white/10",
      )}
    >
      {/* soft spotlight + grain */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute -right-24 -top-24 size-72 rounded-full blur-3xl",
          status.status === "missing" ? "bg-coral/25" : status.status === "unknown" ? "bg-white/10" : "bg-lime/20",
        )}
      />
      <div className="grain pointer-events-none absolute inset-0 opacity-40" aria-hidden />
      <div className={cn("relative p-5 sm:p-7", variant === "compact" && "sm:p-6")}>
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-xl bg-white/10 text-lime">
            <KeyGlyph className="size-5" />
          </span>
          <p className="label-mono !text-stage-ink/70">Key status · {status.name}</p>
          <span className="ml-auto">
            <StatusDot status={status.status} awaiting={latest?.confirmation === "awaiting"} />
          </span>
        </div>

        <div className="mt-5 flex items-center gap-4">
          {holder ? (
            <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 380, damping: 22 }}>
              <Avatar
                name={holder.name}
                src={holder.image}
                size={variant === "compact" ? "lg" : "xl"}
                className={cn("ring-4 ring-lime/40", variant !== "compact" && "size-16 text-2xl sm:size-24 sm:text-3xl")}
              />
            </motion.div>
          ) : (
            <div
              className={cn(
                "flex shrink-0 items-center justify-center rounded-full border-2 border-dashed",
                variant === "compact" ? "size-14" : "size-16 sm:size-24",
                status.status === "missing" ? "border-coral/70 text-coral" : "border-white/25 text-stage-ink/60",
              )}
            >
              <KeyGlyph className={variant === "compact" ? "size-7" : "size-10"} />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[13px] text-stage-ink/60">{holder ? "Current holder" : "Current status"}</p>
            <h2
              className={cn(
                "font-display font-bold leading-[1.05] tracking-tight",
                variant === "compact" ? "text-2xl" : "text-3xl sm:text-4xl",
                status.status === "missing" && "text-coral",
              )}
            >
              {holder ? (holder.id === me ? "You have the keys" : holder.name) : meta.label}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge tone={meta.tone} className={status.status === "unknown" ? "bg-white/10 text-stage-ink/80" : undefined}>
                {meta.label}
              </Badge>
              {latest && latest.type !== "marked_missing" ? (
                <ConfirmationBadge state={latest.confirmation} recipientName={latest.to?.name} />
              ) : null}
              {status.openDisputes > 0 ? <Badge tone="coral">{status.openDisputes} open dispute{status.openDisputes > 1 ? "s" : ""}</Badge> : null}
            </div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/10 text-sm sm:grid-cols-4">
          <Fact label="Since" value={status.holderSince ? formatDateTime(status.holderSince) : "—"} sub={status.holderSince ? relativeTime(status.holderSince) : undefined} />
          <Fact label="Handed over by" value={handedBy?.name ?? (latest?.type === "self_assigned" ? "Self-assigned" : "—")} />
          <Fact label="Previous holder" value={status.previousHolder?.name ?? "—"} />
          <Fact label="Last update" value={latest ? formatDateTime(latest.occurredAt) : "Never"} sub={latest ? `by ${latest.recordedBy.name}` : undefined} />
        </dl>

        {status.status === "unknown" && !latest ? (
          <p className="mt-4 text-sm text-stage-ink/70">Nobody has recorded the keys yet. If they're with you, tap “I have the keys”.</p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {canAct ? (
            <>
              <ClaimKeysButton k={k} me={me} size={variant === "compact" ? "md" : "lg"} className="flex-1 sm:flex-none" />
              <TransferKeysButton
                k={k}
                me={me}
                size={variant === "compact" ? "md" : "lg"}
                className="flex-1 border-white/20 text-stage-ink hover:bg-white/10 sm:flex-none"
              />
            </>
          ) : null}
          {variant === "compact" ? (
            <Button asChild variant="ghost" size="md" className="text-stage-ink/80 hover:bg-white/10 hover:text-stage-ink">
              <Link href="/keys">
                <History /> View key history
              </Link>
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-stage/90 px-3.5 py-3">
      <dt className="label-mono !text-[9.5px] !text-stage-ink/50">{label}</dt>
      <dd className="mt-0.5 truncate font-medium" suppressHydrationWarning>
        {value}
      </dd>
      {sub ? (
        <dd className="truncate text-xs text-stage-ink/50" suppressHydrationWarning>
          {sub}
        </dd>
      ) : null}
    </div>
  );
}
