import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { BrandedPage } from "@/components/BrandedPage";
import { EventBookingView } from "@/components/EventBookingView";
import { movedBooking } from "@/lib/booking";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { formatDateTime } from "@/lib/mail";
import { privateMetadata } from "@/lib/orgPage";
import { editorOf } from "@/lib/session";
import { hostKey, loadEventTypeOf } from "@/lib/slots";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";

type Props = { params: Promise<{ token: string }> };

const loadBooking = cache(async (token: string) => {
  const booking =
    (await db.booking.findUnique({
      where: { manageToken: token },
      include: { attendees: true, organization: { select: { name: true, salutation: true } } },
    })) ?? notFound();
  return { ...booking, voice: voiceOf(booking.language, booking.organization.salutation) };
});

export async function generateMetadata({ params }: Props) {
  const booking = await loadBooking((await params).token);
  return privateMetadata(pageTexts(booking.voice).moveTitle, booking.organization);
}

export default async function ReschedulePage({ params }: Props) {
  const booking = await loadBooking((await params).token);
  const { manageToken: token, voice } = booking;
  // Lädt nur aktive Meeting-Typen
  const et = await loadEventTypeOf(booking);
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
  const timeZone = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  const currentLabel = formatDateTime(booking.startTime, timeZone, pageTexts(voice).locale);
  const chosen = booking.hostWished ? et.hosts.find((h) => h.userId === booking.hostId) : undefined;
  return (
    <BrandedPage org={et.organization} voice={voice}>
      <EventBookingView et={et} voice={voice} wished={chosen && hostKey(chosen)} reschedule={{ token, currentLabel, pending, asRequest, moved: await movedBooking(booking), timeZone }} />
    </BrandedPage>
  );
}
