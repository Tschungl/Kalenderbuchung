import { db } from "@/lib/db";
import { BOOKING_DETAILS } from "@/lib/booking";
import { bookingMails } from "@/lib/bookingMails";
import { enqueue, runSoon } from "@/lib/jobs";

const MIN = 60_000;
/** Wie weit zurück eine verpasste Erinnerung noch nachgeholt wird (z.B. nach Neustart). */
const GRACE_MIN = 30;
/** Wer gerade erst gebucht hat, braucht nicht gleich eine Erinnerung */
const MIN_AGE_MIN = 10;

/**
 * Verschickt alle fälligen Erinnerungen. Fällig ist eine Erinnerung, wenn
 * start - offset <= now < start - offset + GRACE und sie noch nicht verschickt wurde.
 * ReminderLog (bookingId, offsetMin) ist eindeutig, deshalb geht jede genau einmal raus.
 */
export async function sendDueReminders(now = new Date()) {
  const rows = await db.organization.findMany({
    where: { reminderOffsetsMin: { isEmpty: false } },
    distinct: ["reminderOffsetsMin"],
    select: { reminderOffsetsMin: true },
  });
  let sent = 0;
  for (const offsetMin of new Set(rows.flatMap((r) => r.reminderOffsetsMin))) {
    const bookings = await db.booking.findMany({
      where: {
        organization: { reminderOffsetsMin: { has: offsetMin } },
        status: "CONFIRMED",
        startTime: { gt: new Date(now.getTime() + (offsetMin - GRACE_MIN) * MIN), lte: new Date(now.getTime() + offsetMin * MIN) },
        reminders: { none: { offsetMin } },
      },
      include: BOOKING_DETAILS,
    });
    for (const booking of bookings) {
      const dueAt = booking.startTime.getTime() - offsetMin * MIN;
      if (booking.createdAt.getTime() + MIN_AGE_MIN * MIN > dueAt) continue;
      const coHosts = booking.coHostIds.length ? await db.user.findMany({ where: { id: { in: booking.coHostIds } } }) : [];
      const mails = bookingMails({ ...booking, hosts: [booking.host, ...coHosts] }, { type: "reminder", offsetMin });
      const jobIds = await db.$transaction(async (tx) => {
        // Schlägt der Eintrag fehl, hat eine andere App-Instanz die Erinnerung schon übernommen
        const { count } = await tx.reminderLog.createMany({ data: { bookingId: booking.id, offsetMin }, skipDuplicates: true });
        if (!count) return null;
        return enqueue(
          tx,
          booking.organizationId,
          mails.map((mail) => ({ kind: "mail", payload: { ...mail, onlyIf: { bookingId: booking.id, status: "CONFIRMED" } }, expiresAt: booking.startTime })),
        );
      });
      if (!jobIds) continue;
      await runSoon(jobIds);
      sent++;
    }
  }
  return sent;
}
