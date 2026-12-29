import { notFound } from "next/navigation";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { EventTypeForm } from "@/components/EventTypeForm";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/session";
import { deleteEventType, updateEventType } from "../../actions";

export default async function EditEventTypePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { org } = await requireMember();
  const eventType = await db.eventType.findFirst({ where: { id, organizationId: org.id, archivedAt: null }, include: { hosts: true } });
  if (!eventType) notFound();
  const [members, upcoming] = await Promise.all([
    db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true } }),
    db.booking.count({ where: { eventTypeId: id, status: "CONFIRMED", startTime: { gt: new Date() } } }),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="page-title">{eventType.title}</h1>
      <EventTypeForm
        action={updateEventType.bind(null, eventType.id)}
        eventType={eventType}
        members={members}
        selectedHosts={eventType.hosts}
      />
      <ConfirmButton
        action={deleteEventType.bind(null, eventType.id)}
        label="Meeting-Typ löschen"
        className="btn-secondary text-bad"
        title={`„${eventType.title}“ löschen?`}
        text={
          "Die Buchungsseite und alle Links darauf funktionieren dann nicht mehr. Bisherige Buchungen bleiben in der Übersicht und der Statistik." +
          (upcoming > 0 ? ` ${upcoming === 1 ? "Ein kommender Termin findet" : `${upcoming.toLocaleString("de-DE")} kommende Termine finden`} weiterhin statt.` : "") +
          " Zum Pausieren genügt es, den Meeting-Typ auszublenden."
        }
        confirmLabel="Endgültig löschen"
      />
    </div>
  );
}
