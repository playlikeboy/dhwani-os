import Link from "next/link";
import { ArrowRight, CalendarCheck2, Guitar, LineChart, ShieldCheck, Users } from "lucide-react";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { Cassette, DhwaniLogo, DrumIcon, Equalizer, GuitarIcon, KeysIcon, MicIcon, Vinyl, Waveform } from "@/components/music/art";
import { getActor, homeFor } from "@/server/session";

export const dynamic = "force-dynamic";

async function heroStats() {
  try {
    const r = await db.execute<{ members: number; bands: number; hours: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM club_memberships WHERE status = 'active') AS members,
        (SELECT count(*)::int FROM bands WHERE status = 'approved') AS bands,
        (SELECT coalesce(round(sum(duration_minutes) / 60.0), 0)::int FROM member_activities WHERE revoked_at IS NULL) AS hours
    `);
    return r.rows[0] ?? { members: 0, bands: 0, hours: 0 };
  } catch {
    return { members: 0, bands: 0, hours: 0 };
  }
}

const FEATURES = [
  { icon: CalendarCheck2, title: "Book the jam room", body: "A live calendar of the music room. Drag to pick a slot, confirmed in seconds — no double bookings, ever." },
  { icon: Guitar, title: "Bands get a home", body: "Profiles, open positions, join requests and rehearsal history for every official Dhwani band." },
  { icon: Users, title: "Find your bandmates", body: "Need a drummer who loves blues? Search every musician in the club by role, genre and batch." },
  { icon: LineChart, title: "Your practice, visualised", body: "A contribution graph that fills up only when you actually show up and play." },
  { icon: ShieldCheck, title: "Members only", body: "Only approved Dhwani members can book. Admins manage access, approvals and the room." },
];

export default async function Landing() {
  const actor = await getActor();
  const stats = await heroStats();
  const cta = actor ? { href: homeFor(actor), label: "Open Dhwani" } : { href: "/login", label: "Sign in with Google" };
  return (
    <div className="grain relative min-h-dvh overflow-hidden bg-[#0b0b0a] text-[#f3efe2]">
      <div className="pointer-events-none absolute -top-40 right-[-10%] size-[42rem] rounded-full bg-[#c6f432]/12 blur-3xl" />
      <div className="pointer-events-none absolute bottom-[-20%] left-[-10%] size-[36rem] rounded-full bg-[#ff6b4a]/10 blur-3xl" />

      <header className="pt-safe relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <DhwaniLogo size={38} />
          <span className="font-display text-xl font-bold tracking-tight">Dhwani OS</span>
        </Link>
        <Button asChild size="sm" variant="primary">
          <Link href={cta.href}>{actor ? "Open app" : "Sign in"}</Link>
        </Button>
      </header>

      <main className="relative z-10">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-10 pt-8 sm:px-8 lg:grid-cols-[1.2fr_1fr] lg:pt-16">
          <div>
            <p className="mb-5 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-[#c6f432]">
              <Equalizer bars={4} className="h-3" /> Music Society of BIT Mesra · est. 1998
            </p>
            <h1 className="font-display text-[3rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-7xl lg:text-[5.5rem]">
              Make music.
              <br />
              Find your people.
              <br />
              <span className="relative inline-block text-[#c6f432]">
                Own the stage.
                <svg viewBox="0 0 300 12" className="absolute -bottom-2 left-0 w-full" aria-hidden>
                  <path
                    d="M2 8 Q 40 2 75 7 T 150 6 T 225 7 T 298 5"
                    fill="none"
                    stroke="#c6f432"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray="320"
                    strokeDashoffset="320"
                    style={{ animation: "draw 1.2s .4s ease-out forwards" }}
                  />
                </svg>
              </span>
            </h1>
            <p className="mt-7 max-w-lg text-lg text-[#b9b5a6]">
              Dhwani OS is the club’s digital home — room bookings, bands, practice streaks, events and gear, from the
              first jam to the biggest night of NAAD.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="xl" data-sound="strum">
                <Link href={cta.href}>
                  {cta.label} <ArrowRight />
                </Link>
              </Button>
              <span className="text-sm text-[#7f7c70]">Installable app · works on any phone</span>
            </div>
            <dl className="mt-10 grid max-w-md grid-cols-3 gap-4">
              {[
                { k: "members", v: stats.members, l: "Active members" },
                { k: "bands", v: stats.bands, l: "Official bands" },
                { k: "hours", v: stats.hours, l: "Hours played" },
              ].map((s) => (
                <div key={s.k} className="border-l border-[#3a3a34] pl-3">
                  <dt className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#7f7c70]">{s.l}</dt>
                  <dd className="mt-1 font-display text-3xl font-semibold tabular-nums">{s.v}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative mx-auto aspect-square w-full max-w-md">
            <Vinyl className="absolute inset-0 size-full drop-shadow-[0_40px_60px_rgba(0,0,0,.6)]" />
            <div className="absolute -bottom-4 -left-6 w-52 rotate-[-8deg] animate-float drop-shadow-2xl sm:w-60">
              <Cassette />
            </div>
            <div className="absolute -right-2 top-6 flex flex-col gap-3">
              {[MicIcon, GuitarIcon, DrumIcon, KeysIcon].map((Icon, i) => (
                <span
                  key={i}
                  className="flex size-12 animate-float items-center justify-center rounded-2xl border border-[#3a3a34] bg-[#131311]/90 text-[#c6f432] backdrop-blur"
                  style={{ animationDelay: `${i * 0.6}s` }}
                >
                  <Icon className="size-6" />
                </span>
              ))}
            </div>
          </div>
        </section>

        <div className="h-24 text-[#c6f432]/80 sm:h-32">
          <Waveform bars={96} />
        </div>

        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#8fa58a]">// side b · tracklist</p>
          <h2 className="mt-3 max-w-2xl font-display text-4xl font-semibold tracking-tight sm:text-5xl">
            Everything the club runs on, in one place.
          </h2>
          <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <li
                key={f.title}
                className="group relative overflow-hidden rounded-3xl border border-[#262622] bg-[#131311] p-6 transition-colors hover:border-[#c6f432]/40"
              >
                <span className="font-mono text-xs text-[#7f7c70]">0{i + 1}</span>
                <f.icon className="mt-6 size-7 text-[#c6f432] transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110" />
                <h3 className="mt-4 text-xl font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#b9b5a6]">{f.body}</p>
              </li>
            ))}
            <li className="flex flex-col justify-between rounded-3xl bg-[#c6f432] p-6 text-[#131a05]">
              <p className="font-display text-2xl font-semibold leading-tight">“Where words leave off, music begins.”</p>
              <Button asChild variant="ink" className="mt-6 self-start !bg-[#131a05] !text-[#c6f432]">
                <Link href={cta.href}>
                  Join the jam <ArrowRight />
                </Link>
              </Button>
            </li>
          </ol>
        </section>
      </main>

      <footer className="pb-safe relative z-10 mx-auto flex max-w-6xl flex-col gap-2 border-t border-[#262622] px-5 py-8 text-sm text-[#7f7c70] sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <span>Dhwani — Music Society of BIT Mesra, Ranchi</span>
        <span className="flex gap-4">
          <a href="https://www.instagram.com/dhwani.bitmesra" className="hover:text-[#f3efe2]" rel="noreferrer" target="_blank">
            Instagram
          </a>
          <a href="https://youtube.com/@dhwani-musicclubbitmesra4525" className="hover:text-[#f3efe2]" rel="noreferrer" target="_blank">
            YouTube
          </a>
        </span>
      </footer>
    </div>
  );
}
