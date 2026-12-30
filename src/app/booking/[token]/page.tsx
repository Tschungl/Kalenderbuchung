import type { Booking } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CancelBookingButton } from "@/components/CancelBookingButton";
import { BrandedPage } from "@/components/BrandedPage";
import { OrgMark } from "@/components/OrgMark";
import { CalendarLinks } from "@/components/booking/CalendarLinks";
import { FollowUpStop } from "@/components/booking/FollowUpStop";
import { HostNote } from "@/components/booking/HostNote";
import { VideoLink } from "@/components/booking/VideoLink";
import { bookAgainUrl } from "@/lib/appUrl";
import { minutesOf } from "@/lib/bookable";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { calendarLinks } from "@/lib/calendarLinks";
import { publicPlace } from "@/lib/conference";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { asksFollowUp } from "@/lib/followUp";
import { answersIn, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { privateMetadata } from "@/lib/orgPage";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";
import { lacksLink } from "@/lib/videoLink";

type Props = { params: Promise<{ token: string }> };

/** Pro Seitenaufruf nur eine Abfrage für Titel und Inhalt */
const loadBooking = cache(async (token: string) => {
  const booking = (await db.booking.findUnique({ where: { manageToken: token }, include: BOOKING_DETAILS })) ?? notFound();
  return { ...booking, voice: voiceOf(booking.language, booking.organization.salutation) };
});

export async function generateMetadata({ params }: Props) {
  const booking = await loadBooking((await params).token);
  return privateMetadata(pageTexts(booking.voice).manageTitle, booking.organization);
}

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

export default async function ManageBookingPage({ params }: Props) {
  const booking = await loadBooking((await params).token);
  const { organization: org, host, status, manageToken: token, voice } = booking;
  const et = inLanguage(booking.eventType, voice);
  const linked = await linkedBooking(booking);
  const tx = pageTexts(voice);
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  const at = (date: Date) => formatDateTime(date, tz, tx.locale);
  const now = new Date();
  const deadline = changeDeadline(booking);
  const confirmed = status === "CONFIRMED";
  const open = confirmed || status === "PENDING";
  const upcoming = booking.startTime > now;
  const place = publicPlace(et);
  const answers = answersIn(et, readAnswers(booking.intakeAnswers), voice);
  const linkTo = (label: string) => linked && <Link href={`/booking/${linked.manageToken}`} className="link">{label}</Link>;
  const oldBooking = linked && linkTo(tx.toBookingOn(at(linked.startTime)));
  const reason = booking.cancelReason && <p className="mt-1 whitespace-pre-line text-soft">{tx.reasonGiven(booking.cancelReason)}</p>;
  return (
    <BrandedPage org={org} voice={voice}>
      <div className="mx-auto max-w-lg overflow-clip rounded-[1.25rem] bg-surface shadow-[0_16px_40px_-18px_rgb(10_30_22/0.22)]">
        <div className="booking-stub space-y-6 p-6 sm:p-8 min-[900px]:before:hidden min-[900px]:after:hidden">
          <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{et.title}</h1>
            <p className="mt-2 text-lg font-semibold">{at(booking.startTime)}</p>
            <p className="mt-1 text-sm">{tx.minutesWith(minutesOf(booking), host.name ?? host.email ?? org.name)}</p>
            {place && open && <p className="mt-1 text-sm [overflow-wrap:anywhere]">{place}</p>}
          </div>
        </div>
        <div className="space-y-6 p-6 sm:p-8">
          {status === "PENDING" && (
            <div>
              <p className="text-lg font-bold">{upcoming ? tx.notYetConfirmed : tx.requestClosed.TIMEOUT}</p>
              {upcoming && <p className="mt-1 text-soft">{tx.waitForConfirmation}</p>}
              {linked && <p className="mt-3 text-soft">{upcoming ? tx.oldTimeStands : tx.oldTimeRemains} {oldBooking}</p>}
            </div>
          )}
          {status === "DECLINED" && (
            <>
              <div>
                <p className="font-medium text-bad">{tx.requestClosed[booking.closedBy ?? "HOST"]}</p>
                {reason}
              </div>
              {linked ? (
                <p>{tx.oldTimeRemains} {oldBooking}</p>
              ) : (
                et.active && <a href={bookAgainUrl(booking)} className="btn">{tx.otherTime}</a>
              )}
            </>
          )}
          {status === "CANCELLED" &&
            (linked ? (
              <p className="font-medium">{tx.wasMoved} {linkTo(tx.toNewBooking)}</p>
            ) : (
              <>
                <div>
                  <p className="font-medium text-bad">{tx.wasCancelled}</p>
                  {reason}
                </div>
                {et.active && <a href={bookAgainUrl(booking)} className="btn">{tx.bookAgain}</a>}
              </>
            ))}
          {confirmed && !upcoming && <p className="text-soft">{tx.isOver}</p>}
          {confirmed && upcoming && linked && (
            <div className="rounded-xl bg-raised p-4">
              <p className="font-semibold">{tx.newTimeAsked(at(linked.startTime))}</p>
              <p className="mt-1 text-sm text-soft">{tx.validUntilConfirmed} {linkTo(tx.viewRequest)}</p>
            </div>
          )}
          {confirmed && <VideoLink url={booking.meetingUrl} from={upcoming && lacksLink(booking) ? host.name ?? org.name : null} />}
          {confirmed && upcoming && et.customerNote && <HostNote>{et.customerNote}</HostNote>}
          {confirmed && upcoming && <CalendarLinks links={calendarLinks(booking)} />}
          {answers.length > 0 && open && (
            <dl className="space-y-2 text-sm">
              {answers.map((a) => (
                <div key={a.questionId}>
                  <dt className="font-semibold">{a.question}</dt>
                  <dd className="whitespace-pre-line text-soft [overflow-wrap:anywhere]">{tx.answer(a.answer)}</dd>
                </div>
              ))}
            </dl>
          )}
          {status === "PENDING" && upcoming && (
            <div className="flex flex-wrap items-start gap-3">
              {et.active && <Link href={`/booking/${token}/verschieben`} className="btn">{tx.requestOtherTime}</Link>}
              <CancelBookingButton token={token} pending />
            </div>
          )}
          {confirmed && upcoming && deadline > now && (
            <div>
              <div className="flex flex-wrap items-start gap-3">
                {et.active && !linked && <Link href={`/booking/${token}/verschieben`} className="btn">{tx.move.booking.button}</Link>}
                <CancelBookingButton token={token} />
              </div>
              {et.changeNoticeMin > 0 && <p className="hint">{tx.changeableUntil(at(deadline))}</p>}
            </div>
          )}
          {confirmed && upcoming && deadline <= now && (
            <p className="text-soft">
              {tx.tooLateToChange(at(deadline))}{" "}
              {host.email && <a className="link" href={`mailto:${host.email}`}>{host.email}</a>}
            </p>
          )}
          {open && booking.followUpAllowed && !booking.followUpSentAt && asksFollowUp(et.followUp) && <FollowUpStop token={token} org={org.name} />}
        </div>
      </div>
    </BrandedPage>
  );
}
