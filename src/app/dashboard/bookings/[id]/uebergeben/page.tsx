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
import { getT, pageTitle } from "@/lib/teamLanguage";
import { dayInZone } from "@/lib/zone";
import { handOverBooking } from "../../../actions";

export const generateMetadata = pageTitle("Termin übergeben", "Hand over appointment");

export default async function HandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { org, user, membership, loneHost } = await requireMember();
  const { booking, whole } = (await findAppointment(org.id, storable((await params).id))) ?? notFound();
  if (!mayEdit(booking, user.id, membership.role)) notFound();
  const { groupId } = booking;
  // Ein Gruppentermin hat einen Gastgeber für alle
  if (groupId && !whole) redirect(`/dashboard/bookings/${groupId}/uebergeben`);
  const obstacle = await obstacleFor(booking);
  const customer = (booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0])?.name ?? t("Der Kunde", "The customer");
  const day = dayInZone(booking.startTime.getTime(), user.timeZone);
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <WarmLink href={groupId ? groupPath(groupId) : "/dashboard/bookings"} className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {groupId ? t("Alle Teilnehmer", "All participants") : t("Alle Buchungen", "All bookings")}
        </WarmLink>
        <h1 className="page-title mt-3">{groupId ? t("Gruppentermin übergeben", "Hand over group appointment") : t("Termin übergeben", "Hand over appointment")}</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {booking.eventType.title}{!groupId && t(` mit ${customer}`, ` with ${customer}`)}{t(" am ", " on ")}{formatDateTime(booking.startTime, user.timeZone, t.locale)}{t(", bisher bei ", ", currently with ")}{booking.hostId === user.id ? t("dir", "you") : (booking.host.name ?? booking.host.email)}
          {booking.hostWished && t(". Diese Person hat sich der Kunde ausgesucht.", ". The customer chose this person.")}
        </p>
      </div>
      <div className="card">
        {obstacle ? (
          <p>{t(obstacle)}</p>
        ) : booking.hostId === loneHost ? (
          <p>
            {t("Außer dir ist noch niemand im Team. ", "There is no one else in the team yet. ")}{canManage(membership.role) && <Link href="/dashboard/team" className="link">{t("Jemanden einladen", "Invite someone")}</Link>}
          </p>
        ) : (
          <Suspense fallback={<p className="text-soft">{t("Einen Moment, die Kalender im Team werden abgefragt…", "One moment, checking the team’s calendars…")}</p>}>
            <HandoverForm booking={booking} customer={customer} ownId={user.id} />
          </Suspense>
        )}
      </div>
      {!obstacle && booking.hostId !== loneHost && (
        <p className="text-sm text-soft">
          {booking.hostId === user.id ? t("Bist du den ganzen Tag nicht da", "If you are away all day") : t(`Ist ${booking.host.name ?? booking.host.email} den ganzen Tag nicht da`, `If ${booking.host.name ?? booking.host.email} is away all day`)}? <WarmLink href={absencePath(booking.hostId, { from: day, to: day })} className="link">{t("Alle Termine auf einmal übergeben", "Hand over all appointments at once")}</WarmLink>
        </p>
      )}
    </div>
  );
}

async function HandoverForm({ booking, customer, ownId }: { booking: BookingDetails; customer: string; ownId: string }) {
  const t = await getT();
  const id = booking.groupId ?? booking.id;
  const candidates = await candidatesFor(booking);
  const possible = candidates.some((c) => c.able);
  return (
    <ActionForm action={handOverBooking} className="space-y-6">
      <input type="hidden" name="id" value={id} />
      {!possible && (
        <p>
          {t("Zu dieser Zeit kann niemand übernehmen. ", "No one can take over at this time. ")}<Link href={`/dashboard/bookings/${id}/verschieben`} className="link">{t("Termin verschieben", "Reschedule appointment")}</Link>
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="label">{possible ? t("Wer übernimmt?", "Who is taking over?") : t("Im Team", "In the team")}</legend>
        {candidates.map(({ id: userId, name, able, note }) => (
          <label key={userId} className={`choice items-center ${able ? "" : "cursor-default border-line text-muted hover:border-line"}`}>
            <input type="radio" name="to" value={userId} disabled={!able} required />
            <Avatar name={name} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{name}{userId === ownId && <span className="font-normal text-muted">{t(" (du)", " (you)")}</span>}</span>
              <span className="block text-muted">{t(note)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {possible && (
        <>
          <div>
            <label className="label" htmlFor="note">
              {t("Nachricht dazu ", "Add a message ")}<span className="font-normal text-muted">{t("(optional, liest nur, wer übernimmt)", "(optional, only read by whoever takes over)")}</span>
            </label>
            <textarea className="input" id="note" name="note" rows={3} maxLength={500} />
          </div>
          <p className="text-sm text-soft">
            {booking.groupId ? t("Alle Teilnehmer bekommen eine E-Mail mit der neuen Ansprechperson.", "All participants will receive an email with the new contact person.") : t(`${customer} bekommt eine E-Mail mit der neuen Ansprechperson und eine neue Einladung für den Kalender.`, `${customer} will receive an email with the new contact person and a new calendar invitation.`)}{t(" Die Zeit bleibt gleich.", " The time stays the same.")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton busy={t("Wird übergeben…", "Handing over…")}>{t("Termin übergeben", "Hand over appointment")}</SubmitButton>
            <Link href={booking.groupId ? groupPath(booking.groupId) : "/dashboard/bookings"} className="btn-secondary">{t("Abbrechen", "Cancel")}</Link>
          </div>
        </>
      )}
    </ActionForm>
  );
}
