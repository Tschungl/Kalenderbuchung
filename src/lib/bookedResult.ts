import type { Prisma } from "@prisma/client";
import { calendarLinks } from "@/lib/calendarLinks";
import { changeDeadline } from "@/lib/deadline";
import { mailEnabled } from "@/lib/mail";
import { inLanguage } from "@/lib/translation";
import { lacksLink } from "@/lib/videoLink";

type Shown = Prisma.BookingGetPayload<{ include: { eventType: true; organization: true; attendees: true; host: { select: { name: true } } } }>;

/** Was die Buchungsseite nach dem Buchen oder Verschieben anzeigt */
export function bookedResult(booking: Shown) {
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
    /** Wer aus dem Team es geworden ist. Sonst steht das schon vorher fest. */
    hostName: booking.eventType.mode === "ROUND_ROBIN" ? booking.host.name : null,
    meetingUrl: booking.meetingUrl,
    /** Wer den Link zur Videokonferenz schickt, wenn es keinen gibt */
    linkFrom: !pending && lacksLink(booking) ? booking.host.name ?? booking.organization.name : null,
    /** Hinweise des Gastgebers. Vorher sollen sie nicht zu sehen sein, z.B. wegen eines Türcodes. */
    note: pending ? null : inLanguage(booking.eventType, booking.language).customerNote,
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
