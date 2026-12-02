"use client";
import { dayLong } from "@/components/calendar/types";
import * as React from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { CalendarPlus, Clock, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FloatingNotes, SuccessBurst } from "@/components/music/art";
import { formatDuration, formatTime } from "@/lib/time";
import { play } from "@/lib/sound";
import { downloadIcs } from "./ics";

export type BookedSummary = { id: string; title: string; startsAt: Date; endsAt: Date; status: string };

/** Full-screen celebration after a booking lands. */
export function BookingSuccess({ booking, onAnother }: { booking: BookedSummary; onAnother: () => void }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
    play("book");
  }, []);
  if (!mounted) return null;
  const minutes = Math.round((booking.endsAt.getTime() - booking.startsAt.getTime()) / 60000);
  const pending = booking.status === "pending";
  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="grain fixed inset-0 z-[70] flex flex-col items-center justify-center overflow-hidden bg-bg/95 px-6 text-center backdrop-blur-xl"
      role="dialog"
      aria-modal
      aria-label="Booking confirmed"
    >
      <div className="pointer-events-none absolute left-1/2 top-1/3 size-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-lime/20 blur-3xl" />
      {Array.from({ length: 6 }, (_, i) => (
        <motion.div
          key={i}
          className="pointer-events-none absolute text-lime-text"
          initial={{ y: "60vh", x: `${(i - 2.5) * 16}vw`, opacity: 0, rotate: -20 }}
          animate={{ y: "-70vh", opacity: [0, 1, 1, 0], rotate: 20 }}
          transition={{ duration: 2.6 + (i % 3) * 0.5, delay: i * 0.12, ease: "easeOut" }}
        >
          <FloatingNotes className="w-24" />
        </motion.div>
      ))}
      <SuccessBurst />
      <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.25 }}>
        <p className="label-mono mt-8">{pending ? "// sent for approval" : "// you’re on the schedule"}</p>
        <h2 className="mt-2 text-3xl font-semibold sm:text-4xl">{pending ? "Request sent!" : "Room booked!"}</h2>
        <div className="card mx-auto mt-6 w-full max-w-sm p-4 text-left">
          <p className="font-display text-lg font-semibold">{booking.title}</p>
          <p className="mt-1 text-sm text-ink-2">{dayLong(booking.startsAt)}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-ink-2">
            <Clock className="size-3.5" /> {formatTime(booking.startsAt)} – {formatTime(booking.endsAt)} · {formatDuration(minutes)}
          </p>
          {pending ? <p className="mt-2 text-xs text-amber">An admin will confirm it shortly — we’ll notify you.</p> : null}
        </div>
        <div className="mx-auto mt-6 flex w-full max-w-sm flex-col gap-2">
          <Button asChild size="lg">
            <Link href={`/bookings/${booking.id}`}>View booking</Link>
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              onClick={() =>
                downloadIcs({
                  id: booking.id,
                  title: booking.title,
                  startsAt: booking.startsAt,
                  endsAt: booking.endsAt,
                  url: `${window.location.origin}/bookings/${booking.id}`,
                })
              }
            >
              <CalendarPlus /> Calendar
            </Button>
            <Button variant="secondary" onClick={onAnother}>
              <Plus /> Book another
            </Button>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
