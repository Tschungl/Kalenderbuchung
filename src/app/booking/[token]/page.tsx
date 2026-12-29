import type { Booking } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelBookingButton } from "@/components/CancelBookingButton";
import { BrandedPage, OrgMark } from "@/components/BrandedPage";
import { CalendarLinks } from "@/components/booking/CalendarLinks";
import { bookingPageUrl } from "@/lib/appUrl";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { calendarLinks } from "@/lib/calendarLinks";
import { publicPlace } from "@/lib/conference";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { t } from "@/lib/salutation";

export const metadata = { title: "Termin verwalten", robots: { index: false } };

/**
 * Die Buchung, auf die diese hier verweist: beim festen Termin die offene Anfrage, ihn zu verschieben, beim
 * abgesagten sein Nachfolger und bei einer Anfrage der Termin, der bis zur Zusage weiter gilt.
 */
function linkedBooking({ id, status, rescheduledFromId }: Booking) {
  const select = { manageToken: true, startTime: true };
  if (status === "PENDING" || status === "DECLINED") {
    return rescheduledFromId ? db.booking.findFirst({ where: { id: rescheduledFromId, status: "CONFIRMED" }, select }) : null;
  }
  return db.booking.findFirst({ where: { rescheduledFromId: id, status: status === "CONFIRMED" ? "PENDING" : { in: ["CONFIRMED", "CANCELLED"] } }, select });
}

const DECLINED = {
  HOST: "Diese Anfrage wurde leider abgelehnt.",
  CUSTOMER: "Diese Anfrage wurde zurückgezogen.",
  TIMEOUT: "Diese Anfrage wurde leider nicht rechtzeitig bestätigt.",
};

export default async function ManageBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await db.booking.findUnique({ where: { manageToken: token }, include: BOOKING_DETAILS });
  if (!booking) notFound();
  const { organization: org, eventType: et, host, status } = booking;
  const linked = await linkedBooking(booking);
  const tx = t(org.salutation);
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  const now = new Date();
  const deadline = changeDeadline(booking);
  const confirmed = status === "CONFIRMED";
  const open = confirmed || status === "PENDING";
  const upcoming = booking.startTime > now;
  const place = publicPlace(et);
  const answers = readAnswers(booking.intakeAnswers);
  const linkTo = (label: string) => linked && <Link href={`/booking/${linked.manageToken}`} className="link">{label}</Link>;
  const oldBooking = linked && linkTo(`Zum Termin am ${formatDateTime(linked.startTime, tz)}`);
  return (
    <BrandedPage org={org}>
      <div className="mx-auto max-w-lg overflow-clip rounded-[1.25rem] bg-surface shadow-[0_16px_40px_-18px_rgb(10_30_22/0.22)]">
        <div className="booking-stub space-y-6 p-6 sm:p-8 min-[900px]:before:hidden min-[900px]:after:hidden">
          <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{et.title}</h1>
            <p className="mt-2 text-lg font-semibold">{formatDateTime(booking.startTime, tz)}</p>
            <p className="mt-1 text-sm">
              {et.durationMin} Minuten mit {host.name ?? host.email}
            </p>
            {place && open && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{place}</p>}
          </div>
        </div>
        <div className="space-y-6 p-6 sm:p-8">
          {status === "PENDING" && (
            <div>
              <p className="text-lg font-bold">{upcoming ? "Noch nicht bestätigt" : DECLINED.TIMEOUT}</p>
              {upcoming && <p className="mt-1 text-soft">{tx.waitForConfirmation}</p>}
              {linked && <p className="mt-3 text-soft">{upcoming ? tx.oldTimeStands : tx.oldTimeRemains} {oldBooking}</p>}
            </div>
          )}
          {status === "DECLINED" && (
            <>
              <div>
                <p className="font-medium text-bad">{DECLINED[booking.closedBy ?? "HOST"]}</p>
                {booking.cancelReason && <p className="mt-1 whitespace-pre-line text-soft">Grund: {booking.cancelReason}</p>}
              </div>
              {linked ? (
                <p>{tx.oldTimeRemains} {oldBooking}</p>
              ) : (
                et.active && <a href={bookingPageUrl(org, et.slug)} className="btn">Andere Zeit wählen</a>
              )}
            </>
          )}
          {status === "CANCELLED" &&
            (linked ? (
              <p className="font-medium">Dieser Termin wurde verschoben. {linkTo("Zum neuen Termin")}</p>
            ) : (
              <>
                <div>
                  <p className="font-medium text-bad">Dieser Termin wurde abgesagt.</p>
                  {booking.cancelReason && <p className="mt-1 whitespace-pre-line text-soft">Grund: {booking.cancelReason}</p>}
                </div>
                {et.active && <a href={bookingPageUrl(org, et.slug)} className="btn">Neuen Termin buchen</a>}
              </>
            ))}
          {confirmed && !upcoming && <p className="text-soft">Dieser Termin hat schon stattgefunden.</p>}
          {confirmed && upcoming && linked && (
            <div className="rounded-xl bg-raised p-4">
              <p className="font-semibold">Neue Zeit angefragt: {formatDateTime(linked.startTime, tz)}</p>
              <p className="mt-1 text-sm text-soft">Dieser Termin gilt, bis die neue Zeit bestätigt ist. {linkTo("Anfrage ansehen")}</p>
            </div>
          )}
          {booking.meetingUrl && confirmed && (
            <p>
              <span className="block text-sm font-semibold">Link zur Videokonferenz</span>
              <a href={booking.meetingUrl} target="_blank" rel="noreferrer" className="link break-all text-sm">{booking.meetingUrl}</a>
            </p>
          )}
          {confirmed && upcoming && <CalendarLinks links={calendarLinks(booking)} />}
          {answers.length > 0 && open && (
            <dl className="space-y-2 text-sm">
              {answers.map((a) => (
                <div key={a.questionId}>
                  <dt className="font-semibold">{a.question}</dt>
                  <dd className="whitespace-pre-line text-soft [overflow-wrap:anywhere]">{a.answer}</dd>
                </div>
              ))}
            </dl>
          )}
          {status === "PENDING" && upcoming && (
            <div className="flex flex-wrap items-start gap-3">
              {et.active && <Link href={`/booking/${token}/verschieben`} className="btn">Andere Zeit anfragen</Link>}
              <CancelBookingButton token={token} pending />
            </div>
          )}
          {confirmed && upcoming && deadline > now && (
            <div>
              <div className="flex flex-wrap items-start gap-3">
                {et.active && !linked && <Link href={`/booking/${token}/verschieben`} className="btn">Termin verschieben</Link>}
                <CancelBookingButton token={token} />
              </div>
              {et.changeNoticeMin > 0 && <p className="hint">Möglich bis {formatDateTime(deadline, tz)}.</p>}
            </div>
          )}
          {confirmed && upcoming && deadline <= now && (
            <p className="text-soft">
              {tx.tooLateToChange(formatDateTime(deadline, tz))}{" "}
              {host.email && <a className="link" href={`mailto:${host.email}`}>{host.email}</a>}
            </p>
          )}
        </div>
      </div>
    </BrandedPage>
  );
}
