import { EventTypeForm } from "@/components/EventTypeForm";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/session";
import { createEventType } from "../../actions";

export const metadata = { title: "Neuer Meeting-Typ" };

export default async function NewEventTypePage() {
  const { org, user } = await requireMember();
  const members = await db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true } });
  return (
    <div className="space-y-6">
      <h1 className="page-title">Neuer Meeting-Typ</h1>
      <EventTypeForm action={createEventType} members={members} selectedHosts={[{ userId: user.id, required: true, weight: 1 }]} />
    </div>
  );
}
