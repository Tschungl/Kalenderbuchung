import { notFound, redirect } from "next/navigation";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { movedBooking } from "@/lib/booking";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { formatDateTime } from "@/lib/mail";
import { editorOf } from "@/lib/session";
import { loadEventTypeById } from "@/lib/slots";

export const metadata = { title: "Termin verschieben", robots: { index: false } };

export default async function ReschedulePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const booking = await db.booking.findUnique({ where: { manageToken: token }, include: { attendees: true } });
  if (!booking) notFound();
  // Lädt nur aktive Meeting-Typen
  const et = await loadEventTypeById(booking.eventTypeId);
  const now = new Date();
  const pending = booking.status === "PENDING";
  if (!et || !(pending || booking.status === "CONFIRMED") || booking.startTime < now) redirect(`/booking/${token}`);
  const late = !pending && changeDeadline({ ...booking, eventType: et }) <= now;
  // Fürs eigene Team gibt es keine Frist, und es braucht keine Zusage
  const byTeam = (late || et.requiresConfirmation) && !!(await editorOf(booking));
  if (late && !byTeam) redirect(`/booking/${token}`);
  const asRequest = pending || (et.requiresConfirmation && !byTeam);
  // Zu einem Termin gibt es höchstens eine offene Anfrage
  if (asRequest && !pending && (await db.booking.count({ where: { rescheduledFromId: booking.id, status: "PENDING" } }))) redirect(`/booking/${token}`);
  const tz = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  return (
    <BrandedPage org={et.organization}>
      <EventBookingView
        et={et}
        reschedule={{ token, currentLabel: formatDateTime(booking.startTime, tz), pending, asRequest, moved: movedBooking(booking), timeZone: tz }}
      />
    </BrandedPage>
  );
}
