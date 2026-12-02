import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { Button } from "@/components/ui/button";
import { DhwaniLogo } from "@/components/music/art";
import { PrintButton } from "@/components/analytics/print-button";
import { EVENT_TYPE_LABELS, ROLE_LABELS } from "@/lib/constants";
import { formatDayLong, formatDateTime } from "@/lib/time";
import { getSemesterReport } from "@/server/services/analytics";
import { requireAdmin } from "@/server/session";

export const metadata: Metadata = { title: "Semester report" };

const pct = (v: number) => `${Math.round(v * 100)}%`;

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-line p-3 print:border-[#ccc]">
      <p className="text-[10px] uppercase tracking-[0.14em] text-ink-3 print:text-[#666]">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold">{value}</p>
    </div>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 mt-10 break-after-avoid border-b border-line pb-2 text-xl font-semibold print:border-[#ccc]">{children}</h2>;
}

export default async function SemesterReportPage() {
  const actor = await requireAdmin("analytics.view");
  const r = await getSemesterReport(db, actor);
  const o = r.overview;
  const maxTrend = Math.max(1, ...r.trends.map((t) => t.bookings));
  return (
    <div className="report mx-auto max-w-4xl">
      <style>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          html, body { background: #fff !important; color: #111 !important; }
          aside, header.sticky, nav, [aria-label="Install Dhwani"] { display: none !important; }
          main#main { padding: 0 !important; max-width: none !important; }
          .report * { box-shadow: none !important; }
          .report table { page-break-inside: auto; }
          .report tr { page-break-inside: avoid; }
        }
      `}</style>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/analytics">
            <ArrowLeft /> Analytics
          </Link>
        </Button>
        <PrintButton />
      </div>

      <article className="rounded-3xl bg-surface p-6 sm:p-10 print:rounded-none print:bg-white print:p-0">
        <header className="flex items-start justify-between gap-6 border-b border-line pb-6 print:border-[#ccc]">
          <div>
            <p className="label-mono print:text-[#666]">Semester report · {r.club.academicYear}</p>
            <h1 className="mt-2 text-4xl font-semibold">{r.club.semesterName}</h1>
            <p className="mt-1 text-ink-2 print:text-[#444]">{r.club.fullName}</p>
            <p className="mt-3 text-sm text-ink-3 print:text-[#666]">
              {formatDayLong(r.period.from)} – {formatDayLong(new Date(r.period.to.getTime() - 1))}
            </p>
          </div>
          <DhwaniLogo size={72} />
        </header>

        <H2>Overview</H2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Active members" value={o.activeMembers} />
          <Kpi label="Approved bands" value={o.approvedBands} />
          <Kpi label="Bookings" value={o.totalBookings} />
          <Kpi label="Attended sessions" value={o.completedSessions} />
          <Kpi label="Practice hours" value={o.practiceHours} />
          <Kpi label="Room utilisation" value={pct(o.roomUtilization)} />
          <Kpi label="Cancellation rate" value={pct(o.cancellationRate)} />
          <Kpi label="No-show rate" value={pct(o.noShowRate)} />
        </div>
        <p className="mt-3 text-sm text-ink-2 print:text-[#444]">
          Membership this semester: {r.membership.joined} joined · {r.membership.pending} pending · {r.membership.removed} removed.
          {o.eventsHeld > 0 ? ` ${o.eventsHeld} events held with ${o.eventParticipation} members taking part.` : ""}
        </p>

        <H2>Month by month</H2>
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-xs text-ink-3 print:text-[#666]">
            <tr>
              <th className="py-1.5 font-medium">Month</th>
              <th className="py-1.5 font-medium">Bookings vs attended</th>
              <th className="py-1.5 text-right font-medium">Booked</th>
              <th className="py-1.5 text-right font-medium">Attended</th>
              <th className="py-1.5 text-right font-medium">Hours</th>
              <th className="py-1.5 text-right font-medium">Active</th>
            </tr>
          </thead>
          <tbody>
            {r.trends.map((t) => (
              <tr key={t.month} className="border-t border-line print:border-[#ddd]">
                <td className="py-1.5">{t.label}</td>
                <td className="w-2/5 py-1.5 pr-4">
                  <span className="relative block h-2.5 rounded-full bg-surface-2 print:bg-[#eee]">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-[#b9b19a]" style={{ width: `${(t.bookings / maxTrend) * 100}%` }} />
                    <span className="absolute inset-y-0 left-0 rounded-full bg-[#5f8f00]" style={{ width: `${(t.completedSessions / maxTrend) * 100}%` }} />
                  </span>
                </td>
                <td className="py-1.5 text-right">{t.bookings}</td>
                <td className="py-1.5 text-right font-semibold">{t.completedSessions}</td>
                <td className="py-1.5 text-right">{t.practiceHours}</td>
                <td className="py-1.5 text-right">{t.activeMembers}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <H2>Bands</H2>
        {r.topBands.length === 0 ? (
          <p className="text-sm text-ink-3">No attended band rehearsals this semester.</p>
        ) : (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-ink-3 print:text-[#666]">
              <tr>
                <th className="py-1.5 font-medium">#</th>
                <th className="py-1.5 font-medium">Band</th>
                <th className="py-1.5 text-right font-medium">Booked</th>
                <th className="py-1.5 text-right font-medium">Attended</th>
                <th className="py-1.5 text-right font-medium">Hours</th>
                <th className="py-1.5 text-right font-medium">Consistency</th>
                <th className="py-1.5 text-right font-medium">No-shows</th>
                <th className="py-1.5 text-right font-medium">Score</th>
              </tr>
            </thead>
            <tbody>
              {r.topBands.map((b) => (
                <tr key={b.bandId} className="border-t border-line print:border-[#ddd]">
                  <td className="py-1.5">{b.rank}</td>
                  <td className="py-1.5 font-medium">{b.name}</td>
                  <td className="py-1.5 text-right">{b.bookingCount}</td>
                  <td className="py-1.5 text-right font-semibold">{b.attendedSessions}</td>
                  <td className="py-1.5 text-right">{b.attendedHours}</td>
                  <td className="py-1.5 text-right">{pct(b.consistency)}</td>
                  <td className="py-1.5 text-right">{b.noShows}</td>
                  <td className="py-1.5 text-right">{b.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {r.topBookingBand ? (
          <p className="mt-2 text-xs text-ink-3 print:text-[#666]">
            Most bookings (not a ranking): {r.topBookingBand.name} — {r.topBookingBand.bookingCount} booked, {r.topBookingBand.attendedSessions} attended.
          </p>
        ) : null}

        <H2>Members</H2>
        <div className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
          {[
            ["Most active", r.highlights.mostActive?.displayName],
            ["Most practice hours", r.highlights.mostHours && `${r.highlights.mostHours.displayName} (${r.highlights.mostHours.practiceHours}h)`],
            ["Highest attendance", r.highlights.highestAttendance && `${r.highlights.highestAttendance.displayName} (${r.highlights.highestAttendance.sessions})`],
            ["Most consistent", r.highlights.mostConsistent && `${r.highlights.mostConsistent.displayName} (${r.highlights.mostConsistent.longestStreak}-day streak)`],
            ["Most collaborative", r.highlights.mostCollaborative?.displayName],
          ].map(([k, v]) => (
            <p key={k}>
              <span className="text-ink-3 print:text-[#666]">{k}:</span> {v ?? "—"}
            </p>
          ))}
        </div>
        {r.topMembers.length > 0 ? (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-ink-3 print:text-[#666]">
              <tr>
                <th className="py-1.5 font-medium">#</th>
                <th className="py-1.5 font-medium">Member</th>
                <th className="py-1.5 font-medium">Role</th>
                <th className="py-1.5 text-right font-medium">Sessions</th>
                <th className="py-1.5 text-right font-medium">Hours</th>
                <th className="py-1.5 text-right font-medium">Events</th>
                <th className="py-1.5 text-right font-medium">No-shows</th>
                <th className="py-1.5 text-right font-medium">Score</th>
              </tr>
            </thead>
            <tbody>
              {r.topMembers.map((m) => (
                <tr key={m.userId} className="border-t border-line print:border-[#ddd]">
                  <td className="py-1.5">{m.rank}</td>
                  <td className="py-1.5 font-medium">{m.displayName}</td>
                  <td className="py-1.5">{ROLE_LABELS[m.primaryRole]}</td>
                  <td className="py-1.5 text-right">{m.sessions}</td>
                  <td className="py-1.5 text-right">{m.practiceHours}</td>
                  <td className="py-1.5 text-right">{m.events}</td>
                  <td className="py-1.5 text-right">{m.noShows}</td>
                  <td className="py-1.5 text-right">{m.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}

        <H2>Events</H2>
        {r.events.length === 0 ? (
          <p className="text-sm text-ink-3">No events this semester.</p>
        ) : (
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-ink-3 print:text-[#666]">
              <tr>
                <th className="py-1.5 font-medium">Event</th>
                <th className="py-1.5 font-medium">Type</th>
                <th className="py-1.5 font-medium">When</th>
                <th className="py-1.5 text-right font-medium">Registered</th>
                <th className="py-1.5 text-right font-medium">Attended</th>
              </tr>
            </thead>
            <tbody>
              {r.events.map((e) => (
                <tr key={e.eventId} className="border-t border-line print:border-[#ddd]">
                  <td className="py-1.5 font-medium">
                    {e.title}
                    <span className="block text-xs font-normal text-ink-3 print:text-[#666]">{e.venue}</span>
                  </td>
                  <td className="py-1.5">{EVENT_TYPE_LABELS[e.type as keyof typeof EVENT_TYPE_LABELS] ?? e.type}</td>
                  <td className="py-1.5">{formatDateTime(e.startsAt)}</td>
                  <td className="py-1.5 text-right">{e.registrations}</td>
                  <td className="py-1.5 text-right">{e.attended}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <footer className="mt-12 border-t border-line pt-4 text-xs text-ink-3 print:border-[#ccc] print:text-[#666]">
          Generated {formatDateTime(r.generatedAt)} IST by Dhwani OS. Figures count verified attendance only; booking counts are shown separately.
        </footer>
      </article>
    </div>
  );
}
