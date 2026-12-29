import type { Prisma } from "@prisma/client";
import { calendarLinks } from "@/lib/calendarLinks";
import { changeDeadline } from "@/lib/deadline";

/** Was die Buchungsseite nach dem Buchen oder Verschieben anzeigt */
export function bookedResult(booking: Prisma.BookingGetPayload<{ include: { eventType: true; organization: true; attendees: true } }>) {
  return {
    id: booking.id,
    start: booking.startTime.toISOString(),
    end: booking.endTime.toISOString(),
    meetingUrl: booking.meetingUrl,
    guestNames: booking.attendees.filter((a) => a.isGuest).map((a) => a.name),
    manageToken: booking.manageToken,
    /** Kann der Kunde den Termin noch selbst ändern? */
    changeable: changeDeadline(booking) > new Date(),
    calendarLinks: calendarLinks(booking),
  };
}

export type Booked = ReturnType<typeof bookedResult>;
