import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelBookingButton } from "@/components/CancelBookingButton";
import { BrandedPage, OrgMark } from "@/components/BrandedPage";
import { bookingPageUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";

export const metadata = { title: "Termin verwalten", robots: { index: false } };

export default async function ManageBookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await db.booking.findUnique({
    where: { manageToken: token },
    include: { eventType: { include: { organization: true } }, attendees: true, host: true },
  });
  if (!booking) notFound();
  const org = booking.eventType.organization;
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  const isPast = booking.startTime < new Date();
  const replacement =
    booking.status === "CANCELLED"
      ? await db.booking.findFirst({ where: { rescheduledFromId: booking.id }, select: { manageToken: true } })
      : null;
  return (
    <BrandedPage org={org}>
      <div className="mx-auto max-w-lg overflow-clip rounded-[1.25rem] bg-surface shadow-[0_16px_40px_-18px_rgb(10_30_22/0.22)]">
        <div className="booking-stub space-y-6 p-6 sm:p-8 min-[900px]:before:hidden min-[900px]:after:hidden">
          <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />
          <div>
            <h1 className="text-3xl font-bold tracking-tight">{booking.eventType.title}</h1>
            <p className="mt-2 text-lg font-semibold">{formatDateTime(booking.startTime, tz)}</p>
            <p className="mt-1 text-sm">
              {booking.eventType.durationMin} Minuten mit {booking.host.name ?? booking.host.email}
            </p>
          </div>
        </div>
        <div className="space-y-5 p-6 sm:p-8">
          {booking.meetingUrl && booking.status === "CONFIRMED" && (
            <p>
              <span className="block text-sm font-semibold">Link zur Videokonferenz</span>
              <a href={booking.meetingUrl} target="_blank" rel="noreferrer" className="link break-all text-sm">{booking.meetingUrl}</a>
            </p>
          )}
          {isPast && booking.status === "CONFIRMED" && <p className="text-soft">Dieser Termin hat schon stattgefunden.</p>}
          {booking.status === "CANCELLED" ? (
            replacement ? (
              <p className="font-medium">
                Dieser Termin wurde verschoben. <Link href={`/booking/${replacement.manageToken}`} className="underline">Zum neuen Termin</Link>
              </p>
            ) : (
              <>
                <div>
                  <p className="font-medium text-bad">Dieser Termin wurde abgesagt.</p>
                  {booking.cancelReason && <p className="mt-1 whitespace-pre-line text-soft">Grund: {booking.cancelReason}</p>}
                </div>
                {booking.eventType.active && <a href={bookingPageUrl(org, booking.eventType.slug)} className="btn">Neuen Termin buchen</a>}
              </>
            )
          ) : (
            !isPast && (
              <div className="flex flex-wrap items-start gap-3">
                {booking.eventType.active && (
                  <Link href={`/booking/${token}/verschieben`} className="btn">
                    Termin verschieben
                  </Link>
                )}
                <CancelBookingButton token={token} />
              </div>
            )
          )}
        </div>
      </div>
    </BrandedPage>
  );
}
