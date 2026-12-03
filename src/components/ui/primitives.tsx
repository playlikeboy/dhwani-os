import * as React from "react";
import Link from "next/link";
import { cn, hueOf, initials } from "@/lib/utils";

/* ───────── Card ───────── */
export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card relative", className)} {...props} />;
}

export function CardHeader({
  title,
  eyebrow,
  action,
  className,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end justify-between gap-3 px-5 pt-5", className)}>
      <div className="min-w-0">
        {/* Text eyebrows are not rendered: the heading carries the section. Elements (e.g. a status badge) still show. */}
        {React.isValidElement(eyebrow) ? <div className="mb-1">{eyebrow}</div> : null}
        <h2 className="truncate text-lg font-semibold leading-tight">{title}</h2>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/* ───────── Badge ───────── */
const BADGE_TONES = {
  neutral: "bg-surface-2 text-ink-2",
  lime: "bg-lime/20 text-lime-text",
  solid: "bg-lime text-lime-ink",
  coral: "bg-coral/15 text-coral",
  amber: "bg-amber/15 text-amber",
  danger: "bg-danger/15 text-danger",
  sage: "bg-sage/20 text-sage",
  outline: "border border-line-strong text-ink-2",
} as const;
export type BadgeTone = keyof typeof BADGE_TONES;

export function Badge({
  tone = "neutral",
  className,
  dot,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone; dot?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        BADGE_TONES[tone],
        className,
      )}
      {...props}
    >
      {dot ? <span className="size-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

/** Batch badge, e.g. K24. */
export function BatchBadge({ value, className }: { value: string | null; className?: string }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border border-lime-text/40 bg-lime/15 px-1.5 py-px font-mono text-[10px] font-semibold tracking-wider text-lime-text",
        className,
      )}
      title={`Batch ${value}`}
    >
      {value}
    </span>
  );
}

/* ───────── Avatar ───────── */
const AVATAR_SIZES = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
  xl: "size-24 text-3xl",
} as const;

export function Avatar({
  name,
  src,
  size = "md",
  className,
  ring,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof AVATAR_SIZES;
  className?: string;
  ring?: boolean;
}) {
  const hue = hueOf(name);
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-display font-semibold",
        AVATAR_SIZES[size],
        ring && "ring-2 ring-bg",
        className,
      )}
      style={{ background: `oklch(0.78 0.13 ${hue})`, color: `oklch(0.25 0.06 ${hue})` }}
      aria-hidden={src ? undefined : true}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={name} className="size-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export function AvatarStack({
  people,
  max = 4,
  size = "sm",
}: {
  people: Array<{ name: string; image?: string | null }>;
  max?: number;
  size?: keyof typeof AVATAR_SIZES;
}) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-2">
      {shown.map((p, i) => (
        <Avatar key={i} name={p.name} src={p.image} size={size} ring />
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full bg-surface-3 font-medium text-ink-2 ring-2 ring-bg",
            AVATAR_SIZES[size],
          )}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}

/* ───────── Skeleton ───────── */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

/* ───────── Page header ───────── */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between md:mb-8", className)}>
      <div className="min-w-0 animate-rise">
        {React.isValidElement(eyebrow) ? <div className="mb-2">{eyebrow}</div> : null}
        <h1 className="text-[2rem] font-semibold leading-[1.05] sm:text-4xl md:text-5xl">{title}</h1>
        {description ? <p className="mt-2 max-w-xl text-[15px] text-ink-2">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/* ───────── Stat ───────── */
export function Stat({
  label,
  value,
  hint,
  icon,
  accent,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  accent?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "card relative overflow-hidden p-4",
        accent && "border-transparent bg-lime text-lime-ink",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cn("text-xs font-medium text-ink-3", accent && "text-lime-ink/75")}>{label}</p>
        {icon ? <span className={cn("text-ink-3 [&_svg]:size-4", accent && "text-lime-ink/70")}>{icon}</span> : null}
      </div>
      <p className="mt-2.5 font-display text-3xl font-semibold leading-none tracking-tight tabular-nums md:text-4xl">
        {value}
      </p>
      {hint ? <p className={cn("mt-1.5 text-xs text-ink-3", accent && "text-lime-ink/75")}>{hint}</p> : null}
    </div>
  );
}

/* ───────── Empty state ───────── */
export function EmptyState({
  art,
  title,
  description,
  action,
  className,
}: {
  art?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {art ? <div className="mb-5 text-lime-text">{art}</div> : null}
      <h3 className="text-xl font-semibold">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-sm text-ink-2">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* ───────── Section link ───────── */
export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "text-sm font-medium text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors hover:text-ink hover:decoration-lime-text",
        className,
      )}
    >
      {children}
    </Link>
  );
}
