"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Select, Switch, Textarea } from "@/components/ui/form";
import { Avatar, BatchBadge } from "@/components/ui/primitives";
import { RoleIcon, SuccessBurst, Equalizer } from "@/components/music/art";
import {
  ACADEMIC_YEARS,
  DEPARTMENTS,
  EXPERIENCE_LABELS,
  EXPERIENCE_LEVELS,
  GENRES,
  INSTRUMENTS,
  MUSICAL_ROLES,
  ROLE_LABELS,
  type MusicalRole,
} from "@/lib/constants";
import { profileSchema, type ProfileInput } from "@/lib/validation/profile";
import { completeOnboardingAction } from "@/server/actions/profile";
import { play } from "@/lib/sound";
import { batchBadge, cn } from "@/lib/utils";

type Values = ProfileInput;

const STEPS = [
  { key: "you", title: "Who’s on the mic?", sub: "How you’ll appear to the club.", fields: ["fullName", "displayName", "collegeEmail"] },
  { key: "college", title: "Your college details", sub: "Helps admins verify you’re a BIT Mesra student.", fields: ["rollNo", "department", "entryYear", "academicYear"] },
  { key: "role", title: "What do you play?", sub: "Pick your main role — you can add more.", fields: ["primaryRole", "secondaryRoles", "instruments", "experienceLevel"] },
  { key: "taste", title: "Your sound", sub: "Genres you love and a line about you.", fields: ["genres", "bio", "lookingForBand"] },
] as const;

export function OnboardingWizard({ defaults }: { defaults: { name: string; image: string | null; email: string } }) {
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [dir, setDir] = React.useState(1);
  const [done, setDone] = React.useState<null | "active" | "pending">(null);
  const thisYear = new Date().getFullYear();
  const form = useForm<Values>({
    resolver: zodResolver(profileSchema) as never,
    mode: "onTouched",
    defaultValues: {
      fullName: defaults.name,
      displayName: defaults.name.split(" ")[0] ?? "",
      collegeEmail: defaults.email.endsWith("bitmesra.ac.in") ? defaults.email : "",
      rollNo: "",
      department: "",
      entryYear: thisYear - 1,
      academicYear: 2,
      primaryRole: undefined as unknown as MusicalRole,
      secondaryRoles: [],
      instruments: [],
      genres: [],
      bio: "",
      experienceLevel: "intermediate",
      lookingForBand: true,
    },
  });
  const { register, control, formState, watch, trigger, handleSubmit, setError } = form;
  const errors = formState.errors;
  const entryYear = watch("entryYear");
  const primaryRole = watch("primaryRole");
  const displayName = watch("displayName");

  const go = async (delta: number) => {
    if (delta > 0) {
      const ok = await trigger(STEPS[step]!.fields as unknown as (keyof Values)[]);
      if (!ok) {
        play("error");
        return;
      }
    }
    setDir(delta);
    setStep((s) => Math.max(0, Math.min(STEPS.length - 1, s + delta)));
  };

  const onSubmit = handleSubmit(async (values) => {
    const res = await completeOnboardingAction(values);
    if (!res.ok) {
      play("error");
      if (res.fields) {
        for (const [k, msg] of Object.entries(res.fields)) setError(k as keyof Values, { message: msg });
        const idx = STEPS.findIndex((s) => (s.fields as readonly string[]).some((f) => res.fields && f in res.fields));
        if (idx >= 0) setStep(idx);
      }
      toast.error(res.error);
      return;
    }
    play("success");
    setDone(res.data.status);
    setTimeout(() => {
      router.replace(res.data.status === "active" ? "/dashboard" : "/pending-approval");
      router.refresh();
    }, 2200);
  });

  if (done) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <SuccessBurst />
        <h2 className="mt-8 text-3xl font-semibold">{done === "active" ? "You’re in. Welcome to Dhwani!" : "Application sent!"}</h2>
        <p className="mt-2 text-ink-2">
          {done === "active" ? "Tuning your dashboard…" : "An admin will review it shortly."}
        </p>
      </div>
    );
  }

  const s = STEPS[step]!;
  return (
    <form onSubmit={onSubmit} className="flex flex-col" noValidate>
      {/* progress */}
      <div className="mb-8 flex items-center gap-2" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
        {STEPS.map((st, i) => (
          <span key={st.key} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
            <motion.span
              className="block h-full rounded-full bg-lime"
              initial={false}
              animate={{ width: i < step ? "100%" : i === step ? "50%" : "0%" }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
          </span>
        ))}
      </div>

      <AnimatePresence mode="wait" custom={dir} initial={false}>
        <motion.div
          key={s.key}
          custom={dir}
          initial={{ opacity: 0, x: dir * 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -40 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        >
          <p className="label-mono mb-2">Track 0{step + 1} / 0{STEPS.length}</p>
          <h1 className="text-3xl font-semibold sm:text-4xl">{s.title}</h1>
          <p className="mb-7 mt-1.5 text-ink-2">{s.sub}</p>

          {s.key === "you" ? (
            <div className="space-y-5">
              <div className="flex items-center gap-4 rounded-2xl bg-surface-2 p-4">
                <Avatar name={displayName || defaults.name} src={defaults.image} size="lg" />
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">{displayName || "Your name"}</p>
                  <p className="text-ink-3">Using your Google photo. You can change it later in Settings.</p>
                </div>
              </div>
              <Field label="Full name" error={errors.fullName?.message}>
                <Input {...register("fullName")} autoComplete="name" />
              </Field>
              <Field label="Display name" hint="What bandmates call you on stage." error={errors.displayName?.message}>
                <Input {...register("displayName")} autoComplete="nickname" />
              </Field>
              <Field label="College email" optional error={errors.collegeEmail?.message}>
                <Input {...register("collegeEmail")} type="email" inputMode="email" placeholder="btech10xxx.24@bitmesra.ac.in" />
              </Field>
            </div>
          ) : null}

          {s.key === "college" ? (
            <div className="space-y-5">
              <Field label="Roll number" hint="Visible only to club admins." error={errors.rollNo?.message}>
                <Input {...register("rollNo")} placeholder="BTECH/10066/23" autoCapitalize="characters" />
              </Field>
              <Field label="Branch / department" error={errors.department?.message}>
                <Select {...register("department")}>
                  <option value="">Select your branch</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Year you joined" error={errors.entryYear?.message}>
                  <Select {...register("entryYear", { valueAsNumber: true })}>
                    {Array.from({ length: 8 }, (_, i) => thisYear - i).map((y) => (
                      <option key={y} value={y}>
                        {y}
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
              <div className="flex items-center gap-3 rounded-2xl border border-dashed border-lime-text/40 bg-lime/5 p-4">
                <motion.span key={String(entryYear)} initial={{ scale: 0.6, rotate: -8 }} animate={{ scale: 1, rotate: 0 }}>
                  <BatchBadge value={batchBadge(Number(entryYear))} className="px-2.5 py-1 text-sm" />
                </motion.span>
                <p className="text-sm text-ink-2">Your batch badge — shown next to your name across Dhwani.</p>
              </div>
            </div>
          ) : null}

          {s.key === "role" ? (
            <div className="space-y-6">
              <Controller
                control={control}
                name="primaryRole"
                render={({ field }) => (
                  <div>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {MUSICAL_ROLES.map((r) => {
                        const on = field.value === r;
                        return (
                          <button
                            key={r}
                            type="button"
                            aria-pressed={on}
                            onClick={() => field.onChange(r)}
                            data-sound="strum"
                            className={cn(
                              "flex flex-col items-center gap-2 rounded-2xl border p-3 text-xs font-medium transition-all duration-200 active:scale-95",
                              on
                                ? "border-transparent bg-lime text-lime-ink shadow-[0_10px_30px_-12px_var(--lime)]"
                                : "border-line bg-surface text-ink-2 hover:border-line-strong",
                            )}
                          >
                            <RoleIcon role={r} className="size-7" animate={on} />
                            {ROLE_LABELS[r]}
                          </button>
                        );
                      })}
                    </div>
                    {errors.primaryRole ? <p className="mt-2 text-xs text-danger">Pick your main role</p> : null}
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
                  <Field label="Instruments you play" optional>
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
                      aria-label="Experience level"
                      multiple={false}
                      options={EXPERIENCE_LEVELS.map((l) => ({ value: l, label: EXPERIENCE_LABELS[l] }))}
                      value={field.value ? [field.value] : []}
                      onChange={(v) => v[0] && field.onChange(v[0])}
                    />
                  </Field>
                )}
              />
            </div>
          ) : null}

          {s.key === "taste" ? (
            <div className="space-y-6">
              <Controller
                control={control}
                name="genres"
                render={({ field }) => (
                  <Field label="Genres you enjoy" error={errors.genres?.message}>
                    <ChipGroup aria-label="Genres" options={GENRES} value={field.value ?? []} onChange={field.onChange} max={12} />
                  </Field>
                )}
              />
              <Field label="Short bio" optional hint="Influences, dream gig, the song you can’t stop playing…">
                <Textarea {...register("bio")} maxLength={400} placeholder="Strummer of sad songs. Will play Wonderwall ironically." />
              </Field>
              <Controller
                control={control}
                name="lookingForBand"
                render={({ field }) => (
                  <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface-2 p-4">
                    <span>
                      <span className="flex items-center gap-2 text-sm font-semibold">
                        <Equalizer bars={3} className="h-3 text-lime-text" /> Open to joining a band
                      </span>
                      <span className="text-xs text-ink-3">Shows you in “Find your bandmates”.</span>
                    </span>
                    <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} aria-label="Open to joining a band" />
                  </label>
                )}
              />
            </div>
          ) : null}
        </motion.div>
      </AnimatePresence>

      <div className="pb-safe sticky bottom-0 mt-10 flex items-center gap-3 bg-gradient-to-t from-bg via-bg to-transparent pt-4">
        {step > 0 ? (
          <Button type="button" variant="ghost" onClick={() => go(-1)}>
            <ArrowLeft /> Back
          </Button>
        ) : null}
        <div className="flex-1" />
        {step < STEPS.length - 1 ? (
          <Button type="button" size="lg" onClick={() => go(1)}>
            Continue <ArrowRight />
          </Button>
        ) : (
          <Button type="submit" size="lg" loading={formState.isSubmitting} data-sound="book">
            <Sparkles /> Join Dhwani
          </Button>
        )}
      </div>
    </form>
  );
}
