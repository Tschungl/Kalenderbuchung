import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { BOOKING_DETAILS, hostsOf, mailJobs } from "@/lib/bookingEffects";
import { recheck } from "@/lib/calendarSync";
import { enqueue, runSoon } from "@/lib/jobs";

const MIN = 60_000;
/** Wie weit zurück eine verpasste Erinnerung noch nachgeholt wird (z.B. nach Neustart). */
const GRACE_MIN = 30;
/** Wer gerade erst gebucht hat, braucht nicht gleich eine Erinnerung */
const MIN_AGE_MIN = 10;

/**
 * Verschickt alle fälligen Erinnerungen, ohne Angabe für alle Organisationen. Fällig ist eine Erinnerung, wenn
 * start - offset <= now < start - offset + GRACE und sie noch nicht verschickt wurde.
 * ReminderLog (bookingId, offsetMin) ist eindeutig, deshalb geht jede genau einmal raus.
 */
export async function sendDueReminders({ organizationId, now = new Date() }: { organizationId?: string; now?: Date } = {}) {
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
    } satisfies Prisma.BookingWhereInput;
    const ids = (await db.booking.findMany({ where: due, select: { id: true } })).map((b) => b.id);
    if (!ids.length) continue;
    // Vielleicht wurde er im Kalender gerade verschoben oder gelöscht. Was dann noch fällig ist, zeigt der zweite Blick.
    const waiting = await recheck(ids, now);
    const bookings = await db.booking.findMany({ where: { ...due, id: { in: ids, notIn: waiting } }, include: BOOKING_DETAILS });
    for (const booking of bookings) {
      const dueAt = booking.startTime.getTime() - offsetMin * MIN;
      if (booking.createdAt.getTime() + MIN_AGE_MIN * MIN > dueAt) continue;
      const mails = mailJobs(booking, await hostsOf(booking), { type: "reminder", offsetMin });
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
