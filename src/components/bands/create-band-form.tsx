"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Crown, Plus, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ChipGroup, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { RoleIcon, SuccessBurst } from "@/components/music/art";
import { GENRES, MUSICAL_ROLES, ROLE_LABELS } from "@/lib/constants";
import { createBandSchema, type CreateBandInput } from "@/lib/validation/band";
import { createBandAction, searchFoundersAction } from "@/server/actions/bands";
import { play } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { BandCover } from "./band-cover";
import { ACCENTS } from "./labels";
import { MemberSearch, type MemberHit } from "./member-search";

type Me = { userId: string; displayName: string; avatarUrl: string | null };

export function CreateBandForm({ me, requiresApproval }: { me: Me; requiresApproval: boolean }) {
  const router = useRouter();
  const [founders, setFounders] = React.useState<MemberHit[]>([]);
  const [done, setDone] = React.useState<null | { slug: string; status: string; name: string }>(null);
  const form = useForm<CreateBandInput>({
    resolver: zodResolver(createBandSchema) as never,
    defaultValues: {
      name: "",
      tagline: "",
      primaryGenre: "",
      secondaryGenres: [],
      description: "",
      founderIds: [],
      leaderId: me.userId,
      accentColor: ACCENTS[0],
      logoUrl: "",
      openPositions: [],
    },
  });
  const { register, control, watch, handleSubmit, formState, setValue, setError } = form;
  const positions = useFieldArray({ control, name: "openPositions" });
  const name = watch("name");
  const accent = watch("accentColor") ?? ACCENTS[0];
  const primaryGenre = watch("primaryGenre");
  const secondary = watch("secondaryGenres") ?? [];
  const tagline = watch("tagline");
  const leaderId = watch("leaderId");
  const logoUrl = watch("logoUrl");
  const posValues = watch("openPositions") ?? [];
  const search = React.useCallback((q: string) => searchFoundersAction(q), []);

  React.useEffect(() => {
    setValue("founderIds", founders.map((f) => f.userId));
    if (leaderId !== me.userId && !founders.some((f) => f.userId === leaderId)) setValue("leaderId", me.userId);
  }, [founders, leaderId, me.userId, setValue]);

  const onSubmit = handleSubmit(async (values) => {
    const res = await createBandAction(values);
    if (!res.ok) {
      play("error");
      if (res.fields) for (const [k, m] of Object.entries(res.fields)) setError(k as keyof CreateBandInput, { message: m });
      toast.error(res.error);
      return;
    }
    play("success");
    setDone({ slug: res.data.slug, status: res.data.status, name: values.name });
  });

  if (done) {
    return (
      <div className="flex flex-col items-center py-12 text-center">
        <SuccessBurst />
        <h2 className="mt-8 text-3xl font-semibold">{done.name} is born 🎸</h2>
        <p className="mt-2 max-w-md text-ink-2">
          {done.status === "pending"
            ? "Your band is waiting for a club admin to approve it. Founders can already see it — it goes public on the lineup once approved."
            : "Your band is live on the lineup. Time to book your first rehearsal."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild size="lg">
            <Link href={`/bands/${done.slug}`}>Open band page</Link>
          </Button>
          <Button variant="outline" size="lg" onClick={() => router.push("/bands")}>
            Back to bands
          </Button>
        </div>
      </div>
    );
  }

  const genreOptions = GENRES.filter((g) => g !== primaryGenre);
  const leaderOptions: Me[] = [me, ...founders.map((f) => ({ userId: f.userId, displayName: f.displayName, avatarUrl: f.avatarUrl }))];
  const usedRoles = posValues.map((p) => p.role);

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-8 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-8">
        <Card className="space-y-5 p-5 sm:p-6">
          <p className="label-mono">// 01 · identity</p>
          <Field label="Band name" error={formState.errors.name?.message}>
            <Input {...register("name")} placeholder="e.g. Midnight Raga Collective" maxLength={60} autoComplete="off" />
          </Field>
          <Field label="Tagline" optional error={formState.errors.tagline?.message}>
            <Input {...register("tagline")} placeholder="Indie rock with a tabla heartbeat" maxLength={120} />
          </Field>
          <Field label="Description" error={formState.errors.description?.message} hint="What you play, what you want to become.">
            <Textarea {...register("description")} maxLength={1200} />
          </Field>
          <Field label="Sleeve colour">
            <Controller
              control={control}
              name="accentColor"
              render={({ field }) => (
                <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Accent colour">
                  {ACCENTS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={field.value === c}
                      aria-label={c}
                      onClick={() => field.onChange(c)}
                      className={cn(
                        "size-9 rounded-full ring-offset-2 ring-offset-surface transition-transform active:scale-90",
                        field.value === c && "scale-110 ring-2 ring-ink",
                      )}
                      style={{ background: c }}
                    />
                  ))}
                </div>
              )}
            />
          </Field>
          <Field label="Logo URL" optional hint="An https:// image link. Leave empty for a generated sleeve." error={formState.errors.logoUrl?.message}>
            <Input {...register("logoUrl")} type="url" inputMode="url" placeholder="https://…" />
          </Field>
        </Card>

        <Card className="space-y-5 p-5 sm:p-6">
          <p className="label-mono">// 02 · sound</p>
          <Field label="Primary genre" error={formState.errors.primaryGenre?.message}>
            <Select {...register("primaryGenre")}>
              <option value="">Pick a genre</option>
              {GENRES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
          <Controller
            control={control}
            name="secondaryGenres"
            render={({ field }) => (
              <Field label="Also plays" optional>
                <ChipGroup aria-label="Secondary genres" options={genreOptions} value={field.value ?? []} onChange={field.onChange} max={6} />
              </Field>
            )}
          />
        </Card>

        <Card className="space-y-5 p-5 sm:p-6">
          <p className="label-mono">// 03 · founding lineup</p>
          <MemberSearch
            search={search}
            exclude={founders.map((f) => f.userId)}
            onPick={(m) => setFounders((f) => [...f, m])}
            label="Add founding members"
            placeholder="Add founding members…"
          />
          <ul className="space-y-2">
            {leaderOptions.map((m) => {
              const isLeader = leaderId === m.userId;
              return (
                <li key={m.userId} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-2.5 pr-3">
                  <Avatar name={m.displayName} src={m.avatarUrl} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {m.displayName}
                    {m.userId === me.userId ? <span className="text-ink-3"> (you)</span> : null}
                  </span>
                  <button
                    type="button"
                    onClick={() => setValue("leaderId", m.userId)}
                    aria-pressed={isLeader}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all active:scale-95",
                      isLeader ? "bg-lime text-lime-ink" : "text-ink-3 hover:bg-surface-3 hover:text-ink",
                    )}
                  >
                    <Crown className="size-3.5" /> {isLeader ? "Leader" : "Make leader"}
                  </button>
                  {m.userId !== me.userId ? (
                    <button
                      type="button"
                      aria-label={`Remove ${m.displayName}`}
                      onClick={() => setFounders((f) => f.filter((x) => x.userId !== m.userId))}
                      className="rounded-full p-1.5 text-ink-3 hover:bg-surface-3 hover:text-danger"
                    >
                      <X className="size-4" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-ink-3">Founders join immediately. Only active club members can be added.</p>
        </Card>

        <Card className="space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <p className="label-mono">// 04 · open positions</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={usedRoles.length >= MUSICAL_ROLES.length}
              onClick={() => {
                const next = MUSICAL_ROLES.find((r) => !usedRoles.includes(r));
                if (next) positions.append({ role: next, note: "" });
              }}
            >
              <Plus /> Add role
            </Button>
          </div>
          {positions.fields.length === 0 ? (
            <p className="text-sm text-ink-3">Looking for a drummer? A bassist? Add the roles you need and musicians can find you.</p>
          ) : (
            <ul className="space-y-2">
              {positions.fields.map((f, i) => (
                <li key={f.id} className="grid grid-cols-[1fr_auto] gap-2 rounded-2xl bg-surface-2 p-2.5 sm:grid-cols-[12rem_1fr_auto]">
                  <Select {...register(`openPositions.${i}.role` as const)} aria-label="Role">
                    {MUSICAL_ROLES.map((r) => (
                      <option key={r} value={r} disabled={r !== posValues[i]?.role && usedRoles.includes(r)}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </Select>
                  <Input
                    {...register(`openPositions.${i}.note` as const)}
                    placeholder="Note (optional)"
                    className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto"
                    maxLength={160}
                  />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove role" onClick={() => positions.remove(i)}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Live preview */}
      <aside className="lg:sticky lg:top-8 lg:self-start">
        <p className="label-mono mb-2">// live preview</p>
        <div className="card overflow-hidden">
          <BandCover
            name={name || "Your band"}
            accentColor={accent}
            logoUrl={logoUrl && /^https:\/\//.test(logoUrl) ? logoUrl : null}
            className="h-40"
          />
          <div className="space-y-3 p-4">
            <div>
              <p className="truncate font-display text-xl font-semibold">{name || "Your band"}</p>
              <p className="truncate text-sm text-ink-3">{tagline || "A tagline that slaps"}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {primaryGenre ? <Badge tone="solid">{primaryGenre}</Badge> : <Badge tone="outline">Genre</Badge>}
              {secondary.slice(0, 2).map((g) => (
                <Badge key={g} tone="outline">
                  {g}
                </Badge>
              ))}
            </div>
            {posValues.length ? (
              <div className="flex flex-wrap gap-1.5">
                {posValues.map((p) => (
                  <span key={p.role} className="inline-flex items-center gap-1 rounded-full bg-coral/10 px-2 py-0.5 text-xs text-coral">
                    <RoleIcon role={p.role} className="size-3" animate={false} /> {ROLE_LABELS[p.role]}
                  </span>
                ))}
              </div>
            ) : null}
            <p className="text-xs text-ink-3">{leaderOptions.length} founding {leaderOptions.length === 1 ? "member" : "members"}</p>
          </div>
        </div>
        {requiresApproval ? (
          <p className="mt-3 rounded-2xl bg-amber/10 p-3 text-xs text-amber">
            New bands are reviewed by a club admin before they appear on the public lineup.
          </p>
        ) : null}
        <Button type="submit" size="lg" className="mt-4 w-full" loading={formState.isSubmitting} data-sound="book">
          <Sparkles /> {requiresApproval ? "Submit for approval" : "Create band"}
        </Button>
      </aside>
    </form>
  );
}
