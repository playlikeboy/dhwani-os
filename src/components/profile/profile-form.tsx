"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "motion/react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { Avatar, BatchBadge, Card } from "@/components/ui/primitives";
import { RoleIcon } from "@/components/music/art";
import {
  ACADEMIC_YEARS,
  DEPARTMENTS,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  GENRES,
  INSTRUMENTS,
  MUSICAL_ROLES,
  ROLE_LABELS,
} from "@/lib/constants";
import { profileSchema, type ProfileInput } from "@/lib/validation/profile";
import { updateProfileAction } from "@/server/actions/profile";
import { play } from "@/lib/sound";
import { batchBadge, cn } from "@/lib/utils";

function Section({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <p className="label-mono">{eyebrow}</p>
      <h2 className="mb-5 mt-1 text-xl font-semibold">{title}</h2>
      <div className="space-y-5">{children}</div>
    </Card>
  );
}

export function ProfileForm({ initial, image }: { initial: ProfileInput; image: string | null }) {
  const router = useRouter();
  const thisYear = new Date().getFullYear();
  const form = useForm<ProfileInput>({ resolver: zodResolver(profileSchema) as never, defaultValues: initial, mode: "onTouched" });
  const { register, control, handleSubmit, formState, watch, setError } = form;
  const errors = formState.errors;
  const entryYear = watch("entryYear");
  const primaryRole = watch("primaryRole");
  const displayName = watch("displayName");

  const onSubmit = handleSubmit(
    async (values) => {
      const res = await updateProfileAction(values);
      if (!res.ok) {
        play("error");
        if (res.fields) for (const [k, m] of Object.entries(res.fields)) setError(k as keyof ProfileInput, { message: m });
        toast.error(res.error);
        return;
      }
      play("success");
      toast.success("Profile saved");
      router.push("/profile");
      router.refresh();
    },
    () => {
      play("error");
      toast.error("Please check the highlighted fields.");
    },
  );

  const years = Array.from({ length: 10 }, (_, i) => thisYear + 1 - i);

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <Section eyebrow="// identity" title="You">
        <div className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4">
          <Avatar name={displayName || initial.displayName} src={image} size="lg" />
          <div className="text-sm">
            <p className="flex items-center gap-1.5 font-semibold">
              {displayName || "Your name"} <BatchBadge value={batchBadge(Number(entryYear))} />
            </p>
            <p className="text-ink-3">Photo comes from your Google account.</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" error={errors.fullName?.message}>
            <Input {...register("fullName")} autoComplete="name" />
          </Field>
          <Field label="Display name" error={errors.displayName?.message}>
            <Input {...register("displayName")} autoComplete="nickname" />
          </Field>
        </div>
        <Field label="College email" optional error={errors.collegeEmail?.message}>
          <Input {...register("collegeEmail")} type="email" inputMode="email" />
        </Field>
      </Section>

      <Section eyebrow="// college" title="College details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Roll number" hint="Visible only to club admins." error={errors.rollNo?.message}>
            <Input {...register("rollNo")} placeholder="BTECH/10066/23" autoCapitalize="characters" />
          </Field>
          <Field label="Branch / department" error={errors.department?.message}>
            <Select {...register("department")}>
              <option value="">Select your branch</option>
              {DEPARTMENTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </Select>
          </Field>
          <Field label="Year you joined" error={errors.entryYear?.message}>
            <Select {...register("entryYear", { valueAsNumber: true })}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y} · {batchBadge(y)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Current year" error={errors.academicYear?.message}>
            <Select {...register("academicYear", { valueAsNumber: true })}>
              {ACADEMIC_YEARS.map((y) => (
                <option key={y.value} value={y.value}>
                  {y.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Section>

      <Section eyebrow="// instrument" title="What you play">
        <Controller
          control={control}
          name="primaryRole"
          render={({ field }) => (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {MUSICAL_ROLES.map((r) => {
                const on = field.value === r;
                return (
                  <motion.button
                    whileTap={{ scale: 0.94 }}
                    key={r}
                    type="button"
                    aria-pressed={on}
                    onClick={() => field.onChange(r)}
                    data-sound="strum"
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-2xl border p-3 text-xs font-medium transition-colors",
                      on ? "border-transparent bg-lime text-lime-ink" : "border-line bg-surface text-ink-2 hover:border-line-strong",
                    )}
                  >
                    <RoleIcon role={r} className="size-6" animate={on} />
                    {ROLE_LABELS[r]}
                  </motion.button>
                );
              })}
            </div>
          )}
        />
        <Controller
          control={control}
          name="secondaryRoles"
          render={({ field }) => (
            <Field label="Also into" optional>
              <ChipGroup
                aria-label="Secondary roles"
                options={MUSICAL_ROLES.filter((r) => r !== primaryRole).map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                value={field.value ?? []}
                onChange={field.onChange}
                max={6}
              />
            </Field>
          )}
        />
        <Controller
          control={control}
          name="instruments"
          render={({ field }) => (
            <Field label="Instruments" optional>
              <ChipGroup aria-label="Instruments" options={INSTRUMENTS} value={field.value ?? []} onChange={field.onChange} max={12} />
            </Field>
          )}
        />
        <Controller
          control={control}
          name="experienceLevel"
          render={({ field }) => (
            <Field label="Experience">
              <ChipGroup
                aria-label="Experience"
                multiple={false}
                options={EXPERIENCE_LEVELS.map((l) => ({ value: l, label: EXPERIENCE_LABELS[l] }))}
                value={field.value ? [field.value] : []}
                onChange={(v) => v[0] && field.onChange(v[0])}
              />
            </Field>
          )}
        />
      </Section>

      <Section eyebrow="// sound" title="Taste & bio">
        <Controller
          control={control}
          name="genres"
          render={({ field }) => (
            <Field label="Genres" error={errors.genres?.message}>
              <ChipGroup aria-label="Genres" options={GENRES} value={field.value ?? []} onChange={field.onChange} max={12} />
            </Field>
          )}
        />
        <Field label="Bio" optional>
          <Textarea {...register("bio")} maxLength={400} />
        </Field>
        <Controller
          control={control}
          name="lookingForBand"
          render={({ field }) => (
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface-2 p-4">
              <span>
                <span className="block text-sm font-semibold">Open to joining a band</span>
                <span className="text-xs text-ink-3">Shows you in “Find your bandmates”.</span>
              </span>
              <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} aria-label="Open to joining a band" />
            </label>
          )}
        />
      </Section>

      <div className="pb-safe sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex items-center justify-end gap-2 rounded-full border border-line bg-surface/90 p-2 backdrop-blur md:bottom-4">
        <Button asChild variant="ghost">
          <Link href="/profile">Cancel</Link>
        </Button>
        <Button type="submit" loading={formState.isSubmitting} data-sound="success">
          <Save /> Save profile
        </Button>
      </div>
    </form>
  );
}
