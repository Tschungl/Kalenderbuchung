import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelBookingButton } from "@/components/CancelBookingButton";
import { BrandedPage, OrgMark } from "@/components/BrandedPage";
import { CalendarLinks } from "@/components/booking/CalendarLinks";
import { bookingPageUrl } from "@/lib/appUrl";
import { calendarLinks } from "@/lib/calendarLinks";
import { publicPlace } from "@/lib/conference";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { t } from "@/lib/salutation";

export const metadata = { title: "Termin verwalten", robots: { index: false } };

export default async function ManageBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await db.booking.findUnique({
    where: { manageToken: token },
    include: { eventType: true, organization: true, attendees: true, host: true },
  });
  if (!booking) notFound();
  const { organization: org, eventType: et, host } = booking;
  const tx = t(org.salutation);
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  const now = new Date();
  const deadline = changeDeadline(booking);
  const confirmed = booking.status === "CONFIRMED";
  const upcoming = confirmed && booking.startTime > now;
  const place = publicPlace(et);
  const answers = readAnswers(booking.intakeAnswers);
  const replacement = confirmed ? null : await db.booking.findFirst({ where: { rescheduledFromId: booking.id }, select: { manageToken: true } });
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
            {place && confirmed && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{place}</p>}
          </div>
        </div>
        <div className="space-y-6 p-6 sm:p-8">
          {booking.meetingUrl && confirmed && (
            <p>
              <span className="block text-sm font-semibold">Link zur Videokonferenz</span>
              <a href={booking.meetingUrl} target="_blank" rel="noreferrer" className="link break-all text-sm">{booking.meetingUrl}</a>
            </p>
          )}
          {upcoming && <CalendarLinks links={calendarLinks(booking)} />}
          {answers.length > 0 && confirmed && (
            <dl className="space-y-2 text-sm">
              {answers.map((a) => (
                <div key={a.questionId}>
                  <dt className="font-semibold">{a.question}</dt>
                  <dd className="whitespace-pre-line text-soft [overflow-wrap:anywhere]">{a.answer}</dd>
                </div>
              ))}
            </dl>
          )}
          {confirmed && !upcoming && <p className="text-soft">Dieser Termin hat schon stattgefunden.</p>}
          {upcoming && deadline > now && (
            <div>
              <div className="flex flex-wrap items-start gap-3">
                {et.active && <Link href={`/booking/${token}/verschieben`} className="btn">Termin verschieben</Link>}
                <CancelBookingButton token={token} />
              </div>
              {et.changeNoticeMin > 0 && <p className="hint">Möglich bis {formatDateTime(deadline, tz)}.</p>}
            </div>
          )}
          {upcoming && deadline <= now && (
            <p className="text-soft">
              {tx.tooLateToChange(formatDateTime(deadline, tz))}{" "}
              {host.email && <a className="link" href={`mailto:${host.email}`}>{host.email}</a>}
            </p>
          )}
          {!confirmed &&
            (replacement ? (
              <p className="font-medium">
                Dieser Termin wurde verschoben. <Link href={`/booking/${replacement.manageToken}`} className="underline">Zum neuen Termin</Link>
              </p>
            ) : (
              <>
                <div>
                  <p className="font-medium text-bad">Dieser Termin wurde abgesagt.</p>
                  {booking.cancelReason && <p className="mt-1 whitespace-pre-line text-soft">Grund: {booking.cancelReason}</p>}
                </div>
                {et.active && <a href={bookingPageUrl(org, et.slug)} className="btn">Neuen Termin buchen</a>}
              </>
            ))}
        </div>
      </div>
    </BrandedPage>
  );
}
