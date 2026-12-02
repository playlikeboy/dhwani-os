import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Cassette, DhwaniLogo, Equalizer } from "@/components/music/art";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { formatDayLong } from "@/lib/time";
import { requireSignedIn } from "@/server/session";

export const metadata: Metadata = { title: "Membership status" };

const COPY = {
  pending: {
    eyebrow: "// soundcheck in progress",
    title: "Your application is with the club",
    body: "An admin will review your profile soon. You’ll get a notification the moment you’re approved — then the room, bands and everything else unlock.",
  },
  suspended: {
    eyebrow: "// muted",
    title: "Your membership is suspended",
    body: "You can’t use Dhwani OS while the suspension is active.",
  },
  rejected: {
    eyebrow: "// not this time",
    title: "Your application wasn’t approved",
    body: "If you think this is a mistake, reach out to the club’s executive body.",
  },
  removed: {
    eyebrow: "// signal ended",
    title: "You’re no longer a club member",
    body: "Your history is preserved. Contact the club’s executive body to rejoin.",
  },
} as const;

export default async function PendingPage() {
  const actor = await requireSignedIn();
  if (actor.state === "active") redirect("/dashboard");
  if (actor.state === "onboarding") redirect("/onboarding");
  const c = COPY[actor.state];
  return (
    <main className="grain relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 py-16 text-center">
      <div className="pointer-events-none absolute left-1/2 top-1/3 size-[34rem] -translate-x-1/2 rounded-full bg-lime/10 blur-3xl" />
      <DhwaniLogo size={48} className="mb-8" />
      <Cassette className="relative w-64 drop-shadow-2xl" title={actor.state === "pending" ? "PENDING · SIDE B" : "DHWANI VOL. 1"} />
      <p className="label-mono mt-10 flex items-center gap-2">
        {actor.state === "pending" ? <Equalizer bars={3} className="h-3 text-lime-text" /> : null}
        {c.eyebrow}
      </p>
      <h1 className="mt-3 max-w-lg text-3xl font-semibold sm:text-4xl">{c.title}</h1>
      <p className="mt-3 max-w-md text-ink-2">{c.body}</p>
      {actor.state === "suspended" && actor.suspension ? (
        <div className="card mt-6 max-w-md p-4 text-left text-sm">
          <p>
            <span className="text-ink-3">Reason:</span> {actor.suspension.reason}
          </p>
          <p className="mt-1">
            <span className="text-ink-3">Until:</span>{" "}
            {actor.suspension.endsAt ? formatDayLong(actor.suspension.endsAt) : "further notice"}
          </p>
        </div>
      ) : null}
      <p className="mt-8 text-sm text-ink-3">Signed in as {actor.email}</p>
      <SignOutButton className="mt-3" />
    </main>
  );
}
