import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { BOOKING_DETAILS, type BookingDetails } from "@/lib/bookingEffects";
import { db } from "@/lib/db";
import { candidatesFor, obstacleFor } from "@/lib/handover";
import { formatDateTime } from "@/lib/mail";
import { canManage, mayEdit, requireMember } from "@/lib/session";
import { storable } from "@/lib/security/input";
import { handOverBooking } from "../../../actions";

export const metadata = { title: "Termin übergeben" };

export default async function HandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const { org, user, membership, loneHost } = await requireMember();
  const booking = await db.booking.findFirst({ where: { id: storable((await params).id), organizationId: org.id }, include: BOOKING_DETAILS });
  if (!booking || !mayEdit(booking, user.id, membership.role)) notFound();
  const obstacle = await obstacleFor(booking);
  const customer = (booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0])?.name ?? "Der Kunde";
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <WarmLink href="/dashboard/bookings" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          Alle Buchungen
        </WarmLink>
        <h1 className="page-title mt-3">Termin übergeben</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {booking.eventType.title} mit {customer} am {formatDateTime(booking.startTime, user.timeZone)}, bisher bei {booking.hostId === user.id ? "dir" : (booking.host.name ?? booking.host.email)}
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
    </div>
  );
}

async function HandoverForm({ booking, customer, ownId }: { booking: BookingDetails; customer: string; ownId: string }) {
  const candidates = await candidatesFor(booking);
  const possible = candidates.some((c) => c.able);
  return (
    <ActionForm action={handOverBooking} className="space-y-6">
      <input type="hidden" name="id" value={booking.id} />
      {!possible && (
        <p>
          Zu dieser Zeit kann niemand übernehmen. <a href={`/booking/${booking.manageToken}/verschieben`} target="_blank" className="link">Termin verschieben</a>
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="label">{possible ? "Wer übernimmt?" : "Im Team"}</legend>
        {candidates.map(({ id, name, able, note }) => (
          <label key={id} className={`choice items-center ${able ? "" : "cursor-default border-line text-muted hover:border-line"}`}>
            <input type="radio" name="to" value={id} disabled={!able} required />
            <Avatar name={name} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{name}{id === ownId && <span className="font-normal text-muted"> (du)</span>}</span>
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
            {customer} bekommt eine E-Mail mit der neuen Ansprechperson und eine neue Einladung für den Kalender. Die Zeit bleibt gleich.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton busy="Wird übergeben…">Termin übergeben</SubmitButton>
            <Link href="/dashboard/bookings" className="btn-secondary">Abbrechen</Link>
          </div>
        </>
      )}
    </ActionForm>
  );
}
