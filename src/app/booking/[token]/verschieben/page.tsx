import { notFound, redirect } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { movedBooking } from "@/lib/booking";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { loadEventTypeById } from "@/lib/slots";

export const metadata = { title: "Termin verschieben", robots: { index: false } };

export default async function ReschedulePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await db.booking.findUnique({ where: { manageToken: token }, include: { attendees: true } });
  if (!booking) notFound();
  // Lädt nur aktive Meeting-Typen
  const et = await loadEventTypeById(booking.eventTypeId);
  if (!et || booking.status !== "CONFIRMED" || booking.startTime < new Date()) redirect(`/booking/${token}`);
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  return (
    <BrandedPage org={et.organization}>
      <EventBookingView et={et} reschedule={{ token, currentLabel: formatDateTime(booking.startTime, tz), moved: movedBooking(booking), timeZone: tz }} />
    </BrandedPage>
  );
}
