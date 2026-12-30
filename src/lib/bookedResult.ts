import type { Prisma } from "@prisma/client";
import { calendarLinks } from "@/lib/calendarLinks";
import { changeDeadline } from "@/lib/deadline";
import { mailEnabled } from "@/lib/mail";

/** Was die Buchungsseite nach dem Buchen oder Verschieben anzeigt */
export function bookedResult(booking: Prisma.BookingGetPayload<{ include: { eventType: true; organization: true; attendees: true } }>) {
  // Eine Anfrage kommt erst in die Kalender, wenn ein Gastgeber zugesagt hat
  const pending = booking.status === "PENDING";
  return {
    id: booking.id,
    pending,
    /** Ein Platz in einem Gruppentermin. Dazu lädt der Kalender nicht ein, sonst sähen sich alle Kunden gegenseitig. */
    group: booking.groupId ? { mailed: mailEnabled() } : undefined,
    /** Der bisherige Termin gilt, bis die neue Zeit bestätigt ist */
    keepsOldTime: pending && !!booking.rescheduledFromId,
    start: booking.startTime.toISOString(),
    end: booking.endTime.toISOString(),
    meetingUrl: booking.meetingUrl,
    /** Hinweise des Gastgebers. Vorher sollen sie nicht zu sehen sein, z.B. wegen eines Türcodes. */
    note: pending ? null : booking.eventType.customerNote,
    /** Hier geht es nach einer neuen Buchung weiter, z.B. auf der Webseite des Gastgebers */
    continueAt: booking.rescheduledFromId ? null : booking.eventType.redirectUrl,
    guestNames: booking.attendees.filter((a) => a.isGuest).map((a) => a.name),
    manageToken: booking.manageToken,
    /** Kann der Kunde den Termin noch selbst ändern? */
    changeable: pending || changeDeadline(booking) > new Date(),
    calendarLinks: pending ? [] : calendarLinks(booking),
  };
}

export type Booked = ReturnType<typeof bookedResult>;
