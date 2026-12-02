"use client";
import * as React from "react";
import { Switch as RSwitch } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-xl border border-line-strong/70 bg-surface px-3.5 text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] duration-150 focus:border-lime-text focus:outline-none focus:ring-4 focus:ring-lime/25 disabled:opacity-60 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/20";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(control, "h-11", className)} {...props} />;
  },
);

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...props }, ref) {
    return <textarea ref={ref} className={cn(control, "min-h-24 resize-y py-2.5", className)} {...props} />;
  },
);

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...props }, ref) {
    return (
      <span className="relative block">
        <select ref={ref} className={cn(control, "h-11 appearance-none pr-10", className)} {...props}>
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
      </span>
    );
  },
);

export function Field({
  label,
  hint,
  error,
  optional,
  children,
  className,
  htmlFor,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  optional?: boolean;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  const autoId = React.useId();
  const id = htmlFor ?? autoId;
  const child = React.isValidElement<Record<string, unknown>>(children)
    ? React.cloneElement(children, {
        id: (children.props.id as string | undefined) ?? id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? `${id}-err` : hint ? `${id}-hint` : undefined,
      })
    : children;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="flex items-baseline justify-between text-sm font-medium text-ink">
        <span>{label}</span>
        {optional ? <span className="text-xs font-normal text-ink-3">Optional</span> : null}
      </label>
      {child}
      {error ? (
        <p id={`${id}-err`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
}) {
  return (
    <RSwitch.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      data-sound="toggle"
      className="relative h-7 w-12 shrink-0 rounded-full bg-surface-3 transition-colors duration-200 data-[state=checked]:bg-lime disabled:opacity-50"
    >
      <RSwitch.Thumb className="block size-5 translate-x-1 rounded-full bg-ink shadow transition-transform duration-200 ease-[cubic-bezier(.3,1.5,.5,1)] data-[state=checked]:translate-x-6 data-[state=checked]:bg-lime-ink" />
    </RSwitch.Root>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = React.useId();
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-ink-3">{description}</span> : null}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
    </div>
  );
}

/** Tappable chips for single or multi selection (genres, instruments, roles…). */
export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  multiple = true,
  max,
  "aria-label": ariaLabel,
  className,
}: {
  options: ReadonlyArray<{ value: T; label: string; icon?: React.ReactNode } | T>;
  value: T[];
  onChange: (next: T[]) => void;
  multiple?: boolean;
  max?: number;
  "aria-label"?: string;
  className?: string;
}) {
  const items = options.map((o) => (typeof o === "string" ? { value: o, label: o as string, icon: undefined } : o));
  return (
    <div role="group" aria-label={ariaLabel} className={cn("flex flex-wrap gap-2", className)}>
      {items.map((o) => {
        const on = value.includes(o.value);
        const blocked = !on && multiple && max !== undefined && value.length >= max;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={blocked}
            onClick={() => {
              if (multiple) onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value]);
              else onChange(on ? [] : [o.value]);
            }}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-all duration-150 active:scale-95 disabled:opacity-40",
              on
                ? "border-transparent bg-lime text-lime-ink shadow-[0_6px_18px_-8px_var(--lime)]"
                : "border-line-strong/70 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink",
            )}
          >
            {on ? <Check className="size-3.5" aria-hidden /> : o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Segmented control. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className,
  "aria-label": ariaLabel,
}: {
  options: ReadonlyArray<{ value: T; label: React.ReactNode }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn("inline-flex rounded-full bg-surface-2 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-8 rounded-full px-3.5 text-[13px] font-medium transition-all duration-200",
            value === o.value ? "bg-surface text-ink shadow-sm" : "text-ink-3 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
