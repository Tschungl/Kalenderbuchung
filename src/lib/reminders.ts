import type { Prisma } from "@prisma/client";
import { MAX_DURATION_MIN } from "@/lib/availability";
import { BOOKING_DETAILS, hostsOf, mailJobs, type BookingDetails } from "@/lib/bookingEffects";
import type { BookingEvent } from "@/lib/bookingMails";
import { recheck } from "@/lib/calendarSync";
import { db } from "@/lib/db";
import { readFollowUp, type FollowUp } from "@/lib/followUp";
import { OLDEST_FIRST, takenIn } from "@/lib/group";
import { enqueue, runSoon, type NewJob } from "@/lib/jobs";

const MIN = 60_000;
/** Wie weit zurück eine verpasste Erinnerung noch nachgeholt wird (z.B. nach Neustart). */
const GRACE_MIN = 30;
/** Eine Nachricht nach dem Termin eilt nicht, sie darf auch Stunden später kommen */
const FOLLOW_UP_GRACE_MIN = 6 * 60;
/** Wer gerade erst gebucht hat, braucht nicht gleich eine Erinnerung */
const MIN_AGE_MIN = 10;

type Options = { organizationId?: string; now?: Date };

/** Je Gruppentermin eine Buchung, an deren Erinnerung die der Gastgeber hängt. Sonst bekämen sie eine je Kunde. */
async function firstOfGroups(bookings: { groupId: string | null }[]) {
  const groupIds = [...new Set(bookings.flatMap((b) => b.groupId ?? []))];
  if (!groupIds.length) return new Set<string>();
  const first = await db.booking.findMany({ where: { groupId: { in: groupIds }, status: "CONFIRMED" }, select: { id: true }, distinct: ["groupId"], orderBy: OLDEST_FIRST });
  return new Set(first.map((b) => b.id));
}

async function reminderJobs(booking: BookingDetails, event: BookingEvent, first: Set<string>): Promise<NewJob[]> {
  const hosts = await hostsOf(booking);
  if (!booking.groupId) return mailJobs(booking, hosts, event);
  const forHosts = first.has(booking.id) ? mailJobs(booking, hosts, event, { only: "hosts", taken: await takenIn(db, booking) }) : [];
  return [...mailJobs(booking, hosts, event, { only: "customers" }), ...forHosts];
}

/**
 * Verschickt alle fälligen Erinnerungen, ohne Angabe für alle Organisationen. Fällig ist eine Erinnerung, wenn
 * start - offset <= now < start - offset + GRACE und sie noch nicht verschickt wurde.
 * ReminderLog (bookingId, offsetMin) ist eindeutig, deshalb geht jede genau einmal raus.
 */
export async function sendDueReminders({ organizationId, now = new Date() }: Options = {}) {
  const rows = await db.organization.findMany({
    where: { id: organizationId, reminderOffsetsMin: { isEmpty: false } },
    distinct: ["reminderOffsetsMin"],
    select: { reminderOffsetsMin: true },
  });
  let sent = 0;
  for (const offsetMin of new Set(rows.flatMap((r) => r.reminderOffsetsMin))) {
    const due = {
      organizationId,
      organization: { reminderOffsetsMin: { has: offsetMin } },
      status: "CONFIRMED",
      startTime: { gt: new Date(now.getTime() + (offsetMin - GRACE_MIN) * MIN), lte: new Date(now.getTime() + offsetMin * MIN) },
      reminders: { none: { offsetMin } },
      // Ob der Termin noch stattfindet, muss erst der Gastgeber klären
      calendarGoneAt: null,
      calendarDeclinedAt: null,
    } satisfies Prisma.BookingWhereInput;
    const ids = (await db.booking.findMany({ where: due, select: { id: true } })).map((b) => b.id);
    if (!ids.length) continue;
    // Vielleicht wurde er im Kalender gerade verschoben oder gelöscht. Was dann noch fällig ist, zeigt der zweite Blick.
    const waiting = await recheck(ids, now);
    const bookings = await db.booking.findMany({ where: { ...due, id: { in: ids, notIn: waiting } }, include: BOOKING_DETAILS });
    const first = await firstOfGroups(bookings);
    for (const booking of bookings) {
      const dueAt = booking.startTime.getTime() - offsetMin * MIN;
      if (booking.createdAt.getTime() + MIN_AGE_MIN * MIN > dueAt) continue;
      const mails = await reminderJobs(booking, { type: "reminder", offsetMin }, first);
      const jobIds = await db.$transaction(async (tx) => {
        // Schlägt der Eintrag fehl, hat eine andere App-Instanz die Erinnerung schon übernommen
        const { count } = await tx.reminderLog.createMany({ data: { bookingId: booking.id, offsetMin }, skipDuplicates: true });
        return count ? enqueue(tx, booking.organizationId, mails) : null;
      });
      if (!jobIds) continue;
      await runSoon(jobIds);
      sent++;
    }
  }
  return sent;
}

/**
 * Verschickt die Nachrichten nach dem Termin, die fällig sind. Keine bekommt, wer nicht erschienen ist, wessen
 * Termin im Kalender gelöscht oder vom Kunden dort abgesagt wurde oder wer nicht zugestimmt hat, wenn der Meeting-Typ danach fragt.
 */
export async function sendFollowUps({ organizationId, now = new Date() }: Options = {}) {
  const types = await db.eventType.findMany({
    where: { organizationId, archivedAt: null, followUp: { path: ["enabled"], equals: true } },
    select: { id: true, followUp: true },
  });
  // Eine Abfrage je Abstand statt einer je Meeting-Typ
  const groups = new Map<string, { message: FollowUp; ids: string[] }>();
  for (const { id, followUp } of types) {
    const message = readFollowUp(followUp);
    const key = `${message.afterMin} ${message.askFirst}`;
    groups.set(key, { message, ids: [...(groups.get(key)?.ids ?? []), id] });
  }
  let sent = 0;
  for (const { message: { afterMin, askFirst }, ids } of groups.values()) {
    const endedBefore = now.getTime() - afterMin * MIN;
    const endedAfter = endedBefore - FOLLOW_UP_GRACE_MIN * MIN;
    const wanted: Prisma.BookingWhereInput = {
      status: "CONFIRMED",
      followUpAllowed: askFirst ? true : undefined,
      followUpSentAt: null,
      noShowAt: null,
      calendarGoneAt: null,
      calendarDeclinedAt: null,
      anonymizedAt: null,
      attendees: { some: { isGuest: false, email: { not: null } } },
    };
    const bookings = await db.booking.findMany({
      where: {
        ...wanted,
        eventTypeId: { in: ids },
        // Für das Ende gibt es keinen passenden Index, der Beginn grenzt vorab ein
        startTime: { gt: new Date(endedAfter - MAX_DURATION_MIN * MIN), lt: new Date(endedBefore) },
        endTime: { gt: new Date(endedAfter), lte: new Date(endedBefore) },
      },
      include: BOOKING_DETAILS,
    });
    for (const booking of bookings) {
      const mails = mailJobs(booking, await hostsOf(booking), { type: "followUp", message: readFollowUp(booking.eventType.followUp) });
      const jobIds = await db.$transaction(async (tx) => {
        // Noch einmal alles prüfen: Vielleicht hat der Kunde gerade widerrufen
        const { count } = await tx.booking.updateMany({ where: { ...wanted, id: booking.id }, data: { followUpSentAt: now } });
        return count ? enqueue(tx, booking.organizationId, mails) : null;
      });
      if (!jobIds) continue;
      await runSoon(jobIds);
      sent++;
    }
  }
  return sent;
}
