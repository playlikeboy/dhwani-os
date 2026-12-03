import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { AppError } from "@/server/errors";
import { getEvent, listEventRegistrations } from "@/server/services/events";
import { requireAdmin } from "@/server/session";
import { PageHeader } from "@/components/ui/primitives";
import { AdminEventManager } from "@/components/events/admin-event-manager";
import { EVENT_TYPE_LABELS } from "@/components/events/labels";

export const metadata: Metadata = { title: "Manage event" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminEventPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireAdmin("events.manage");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  let ev;
  try {
    ev = await getEvent(db, actor, id);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const regs = await listEventRegistrations(db, actor, ev.id);
  const people = Object.values(ev.participants).flat();
  return (
    <div>
      <Link href="/admin/events" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" /> All events
      </Link>
      <PageHeader title={ev.title} description={[EVENT_TYPE_LABELS[ev.type], ev.venue].filter(Boolean).join(" · ")} />
      <AdminEventManager
        event={{
          id: ev.id,
          title: ev.title,
          type: ev.type,
          description: ev.description,
          venue: ev.venue,
          startsAt: ev.startsAt.toISOString(),
          endsAt: ev.endsAt.toISOString(),
          capacity: ev.capacity,
          registrationOpen: ev.registrationOpen,
          accentColor: ev.accentColor,
        }}
        status={ev.status}
        slug={ev.slug}
        started={ev.startsAt <= new Date()}
        isOver={ev.isOver}
        people={people.map((p) => ({
          participantId: p.participantId,
          role: p.role,
          attended: p.attended,
          kind: p.kind,
          name: p.name,
          image: p.image,
        }))}
        registrations={regs.map((r) => ({
          userId: r.userId,
          status: r.status,
          name: r.name,
          email: r.email,
          image: r.image,
          attended: r.attended,
        }))}
      />
    </div>
  );
}
