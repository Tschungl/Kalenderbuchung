import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { absencePath } from "@/lib/absencePlan";
import { findAppointment, type BookingDetails } from "@/lib/bookingEffects";
import { groupPath } from "@/lib/group";
import { candidatesFor, obstacleFor } from "@/lib/handover";
import { formatDateTime } from "@/lib/mail";
import { canManage, mayEdit, requireMember } from "@/lib/session";
import { storable } from "@/lib/security/input";
import { dayInZone } from "@/lib/zone";
import { handOverBooking } from "../../../actions";

export const metadata = { title: "Termin übergeben" };

export default async function HandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const { org, user, membership, loneHost } = await requireMember();
  const { booking, whole } = (await findAppointment(org.id, storable((await params).id))) ?? notFound();
  if (!mayEdit(booking, user.id, membership.role)) notFound();
  const { groupId } = booking;
  // Ein Gruppentermin hat einen Gastgeber für alle
  if (groupId && !whole) redirect(`/dashboard/bookings/${groupId}/uebergeben`);
  const obstacle = await obstacleFor(booking);
  const customer = (booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0])?.name ?? "Der Kunde";
  const day = dayInZone(booking.startTime.getTime(), user.timeZone);
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <WarmLink href={groupId ? groupPath(groupId) : "/dashboard/bookings"} className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {groupId ? "Alle Teilnehmer" : "Alle Buchungen"}
        </WarmLink>
        <h1 className="page-title mt-3">{groupId ? "Gruppentermin übergeben" : "Termin übergeben"}</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {booking.eventType.title}{!groupId && ` mit ${customer}`} am {formatDateTime(booking.startTime, user.timeZone)}, bisher bei {booking.hostId === user.id ? "dir" : (booking.host.name ?? booking.host.email)}
          {booking.hostWished && ". Diese Person hat sich der Kunde ausgesucht."}
        </p>
      </div>
      <div className="card">
        {obstacle ? (
          <p>{obstacle}</p>
        ) : booking.hostId === loneHost ? (
          <p>
            Außer dir ist noch niemand im Team. {canManage(membership.role) && <Link href="/dashboard/team" className="link">Jemanden einladen</Link>}
          </p>
        ) : (
          <Suspense fallback={<p className="text-soft">Einen Moment, die Kalender im Team werden abgefragt…</p>}>
            <HandoverForm booking={booking} customer={customer} ownId={user.id} />
          </Suspense>
        )}
      </div>
      {!obstacle && booking.hostId !== loneHost && (
        <p className="text-sm text-soft">
          {booking.hostId === user.id ? "Bist du den ganzen Tag nicht da" : `Ist ${booking.host.name ?? booking.host.email} den ganzen Tag nicht da`}? <WarmLink href={absencePath(booking.hostId, { from: day, to: day })} className="link">Alle Termine auf einmal übergeben</WarmLink>
        </p>
      )}
    </div>
  );
}

async function HandoverForm({ booking, customer, ownId }: { booking: BookingDetails; customer: string; ownId: string }) {
  const id = booking.groupId ?? booking.id;
  const candidates = await candidatesFor(booking);
  const possible = candidates.some((c) => c.able);
  return (
    <ActionForm action={handOverBooking} className="space-y-6">
      <input type="hidden" name="id" value={id} />
      {!possible && (
        <p>
          Zu dieser Zeit kann niemand übernehmen. <Link href={`/dashboard/bookings/${id}/verschieben`} className="link">Termin verschieben</Link>
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="label">{possible ? "Wer übernimmt?" : "Im Team"}</legend>
        {candidates.map(({ id: userId, name, able, note }) => (
          <label key={userId} className={`choice items-center ${able ? "" : "cursor-default border-line text-muted hover:border-line"}`}>
            <input type="radio" name="to" value={userId} disabled={!able} required />
            <Avatar name={name} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{name}{userId === ownId && <span className="font-normal text-muted"> (du)</span>}</span>
              <span className="block text-muted">{note}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {possible && (
        <>
          <div>
            <label className="label" htmlFor="note">
              Nachricht dazu <span className="font-normal text-muted">(optional, liest nur, wer übernimmt)</span>
            </label>
            <textarea className="input" id="note" name="note" rows={3} maxLength={500} />
          </div>
          <p className="text-sm text-soft">
            {booking.groupId ? "Alle Teilnehmer bekommen eine E-Mail mit der neuen Ansprechperson." : `${customer} bekommt eine E-Mail mit der neuen Ansprechperson und eine neue Einladung für den Kalender.`} Die Zeit bleibt gleich.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton busy="Wird übergeben…">Termin übergeben</SubmitButton>
            <Link href={booking.groupId ? groupPath(booking.groupId) : "/dashboard/bookings"} className="btn-secondary">Abbrechen</Link>
          </div>
        </>
      )}
    </ActionForm>
  );
}
