import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginPanel } from "@/components/auth/login-panel";
import { DhwaniLogo, Equalizer, Vinyl, Waveform } from "@/components/music/art";
import { env } from "@/lib/env";
import { getActor, homeFor } from "@/server/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const actor = await getActor();
  if (actor) redirect(homeFor(actor));
  const { error } = await searchParams;
  return (
    <main className="grain relative flex min-h-dvh flex-col overflow-hidden bg-[#0b0b0a] text-[#f3efe2] lg:grid lg:grid-cols-[1.15fr_1fr]">
      {/* Stage */}
      <section className="relative flex min-h-[46dvh] flex-col justify-between overflow-hidden p-6 sm:p-10 lg:min-h-dvh">
        <div className="pointer-events-none absolute -right-24 -top-24 size-[30rem] rounded-full bg-[#c6f432]/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 left-10 size-[26rem] rounded-full bg-[#ff6b4a]/10 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <DhwaniLogo size={44} />
          <div>
            <p className="font-display text-xl font-bold leading-none">Dhwani OS</p>
            <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.2em] text-[#8fa58a]">BIT Mesra · est. 1998</p>
          </div>
        </div>
        <div className="relative my-8 lg:my-0">
          <p className="mb-4 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-[#c6f432]">
            <Equalizer bars={4} className="h-3" /> // signal_flow: on
          </p>
          <h1 className="max-w-xl font-display text-[2.6rem] font-semibold leading-[0.98] tracking-[-0.04em] sm:text-6xl xl:text-7xl">
            Make music.
            <br />
            Find your people.
            <br />
            <span className="text-[#c6f432]">Own the stage.</span>
          </h1>
        </div>
        <div className="relative h-20 text-[#c6f432] sm:h-28">
          <Waveform bars={56} />
        </div>
        <Vinyl className="pointer-events-none absolute -right-28 top-1/2 hidden w-[26rem] -translate-y-1/2 opacity-90 xl:block" />
      </section>

      {/* Sign in */}
      <section className="relative flex flex-1 items-center justify-center rounded-t-[2rem] bg-[#f5f1e6] p-6 text-[#15150f] sm:p-10 lg:rounded-none lg:rounded-l-[2.5rem]">
        <div className="w-full max-w-sm animate-rise">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#7b776a]">Side A · Track 01</p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight">Welcome to the jam room</h2>
          <p className="mb-8 mt-2 text-[15px] text-[#4a483e]">
            {env.googleConfigured ? "Sign in with Google or your email." : "Sign in with a code sent to your email."} New faces are reviewed by the club before they can book the room.
          </p>
          <LoginPanel googleEnabled={env.googleConfigured} passwordEnabled={env.emailPassword} devLogin={env.devLogin} error={error} />
          <p className="mt-8 text-xs leading-relaxed text-[#7b776a]">
            By continuing you agree to use the music room responsibly. Only approved Dhwani members can book sessions.
          </p>
        </div>
      </section>
    </main>
  );
}
