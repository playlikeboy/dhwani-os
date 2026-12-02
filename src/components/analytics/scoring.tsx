import { Ban, CalendarCheck2, Clock, Flame, Users } from "lucide-react";
import type { Weights } from "./leaderboards";

/** Plain-language explanation of the anti-spam scoring. Server component. */
export function ScoringExplainer({ weights }: { weights: Weights }) {
  const items = [
    { icon: CalendarCheck2, title: "Show up", body: `+${weights.session} per session you actually attended (check-in or admin confirmed).` },
    { icon: Clock, title: "Put in the hours", body: `+${weights.hour} per hour played — less than a session, so many short jams beat one long slot.` },
    { icon: Flame, title: "Stay consistent", body: `+${weights.activeDay} per active day and +${weights.streakDay} per day of your longest streak.` },
    { icon: Users, title: "Play together", body: `+${weights.event} per event, +${weights.collaborator} per bandmate or band you played with.` },
    { icon: Ban, title: "No-shows hurt", body: `−${weights.noShowPenalty} per booking you didn’t turn up for. Booking alone earns nothing.` },
  ];
  return (
    <section className="card p-5">
      <p className="label-mono">// how scoring works</p>
      <h2 className="mt-1 text-lg font-semibold">Only real music counts</h2>
      <ul className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {items.map((it) => (
          <li key={it.title} className="rounded-2xl bg-surface-2 p-3.5">
            <it.icon className={it.title === "No-shows hurt" ? "size-5 text-coral" : "size-5 text-lime-text"} aria-hidden />
            <p className="mt-2 text-sm font-semibold">{it.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-2">{it.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
