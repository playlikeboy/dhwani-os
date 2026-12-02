"use client";
import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { DoorOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { Equalizer, SuccessBurst } from "@/components/music/art";
import { checkInByCodeAction } from "@/server/actions/bookings";
import { formatTime } from "@/lib/time";
import { play } from "@/lib/sound";
import { CheckInPanel, extractCode } from "./check-in-panel";

type Done = { id: string; title: string; startsAt: Date; endsAt: Date; alreadyCheckedIn: boolean };

export function CheckInFlow({ initialCode }: { initialCode?: string }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<Done | null>(null);
  const tried = React.useRef(false);

  const submit = React.useCallback(async (code: string) => {
    setBusy(true);
    setError(null);
    const res = await checkInByCodeAction(extractCode(code));
    setBusy(false);
    if (!res.ok) {
      play("error");
      setError(res.error);
      return;
    }
    play("success");
    setDone({ ...res.data, startsAt: new Date(res.data.startsAt), endsAt: new Date(res.data.endsAt) });
  }, []);

  // Scanning the room QR with the phone camera lands here with ?code= — check in straight away.
  React.useEffect(() => {
    if (initialCode && !tried.current) {
      tried.current = true;
      void submit(initialCode);
    }
  }, [initialCode, submit]);

  return (
    <AnimatePresence mode="wait">
      {done ? (
        <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="py-6 text-center">
          <SuccessBurst />
          <p className="label-mono mt-8">{done.alreadyCheckedIn ? "// already on the list" : "// signal received"}</p>
          <h2 className="mt-2 text-3xl font-semibold">{done.alreadyCheckedIn ? "You’re already checked in" : "You’re in. Make some noise!"}</h2>
          <p className="mt-2 text-ink-2">
            {done.title} · {formatTime(done.startsAt)} – {formatTime(done.endsAt)}
          </p>
          <p className="mt-1 text-sm text-lime-text">This session now counts toward your activity graph.</p>
          <div className="mt-6 flex justify-center gap-2">
            <Button asChild>
              <Link href={`/bookings/${done.id}`}>Open session</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/activity">My activity</Link>
            </Button>
          </div>
        </motion.div>
      ) : (
        <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <Card className="grain overflow-hidden p-6">
            <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-lime/20 blur-3xl" />
            <div className="relative mb-5 flex items-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-2xl bg-lime text-lime-ink">
                <DoorOpen className="size-6" />
              </span>
              <div>
                <p className="font-display text-xl font-semibold">I’m in the room</p>
                <p className="flex items-center gap-1.5 text-sm text-ink-3">
                  {busy ? (
                    <>
                      <Equalizer bars={3} className="h-3 text-lime-text" /> Checking you in…
                    </>
                  ) : (
                    "Check-in opens a few minutes before your session."
                  )}
                </p>
              </div>
            </div>
            <CheckInPanel busy={busy} initialCode={initialCode} onSubmit={submit} />
            {error ? (
              <p role="alert" className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
                {error}
              </p>
            ) : null}
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
