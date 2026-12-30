import { randomBytes } from "crypto";
import type { Interval } from "@/lib/availability";
import { cancelBooking } from "@/lib/booking";
import { BOOKING_DETAILS, claimEnd, hostsOf, mailJobs, seriesMailJobs, type BookingDetails } from "@/lib/bookingEffects";
import { visibleBookings, type Access } from "@/lib/bookingFilter";
import type { Actor, SeriesEvent } from "@/lib/bookingMails";
import { firstDayToLoad } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { takenIn } from "@/lib/group";
import { enqueue, runSoon } from "@/lib/jobs";
import { inParallel } from "@/lib/parallel";
import { mayEdit } from "@/lib/session";
import { MAX_RANGE_DAYS, atAnyTime, getOffers, type LoadedEventType } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { both, type Both } from "@/lib/texts/team";
import { dayOff } from "@/lib/week";
import { dayInZone } from "@/lib/zone";

/**
 * Serien: Das Team trägt jemanden für mehrere Termine auf einmal ein. Jeder davon ist eine eigene Buchung mit eigenem Link
 * und lässt sich einzeln verschieben oder absagen, `Booking.seriesId` hält sie zusammen. Damit nicht zu jedem eine Mail und
 * eine Einladung kommt, verschickt der Kalender nichts, und eine einzige Mail nennt alle.
 */

/** Mehr gleichzeitige Anfragen an denselben Kalender bremsen Google und Microsoft aus */
const AT_ONCE = 3;

const inOrder = (a: { startTime: Date }, b: { startTime: Date }) => a.startTime.getTime() - b.startTime.getTime();

/** Sagt allen Beteiligten in einer Mail Bescheid. Bleibt nur ein Termin übrig, ist es die übliche. `reminder`: Wer diesen Auftrag löscht, verschickt sie. */
async function tell(bookings: BookingDetails[], event: SeriesEvent, reminder?: number) {
  const [first, ...others] = [...bookings].sort(inOrder);
  const jobs = others.length
    ? await seriesMailJobs([first, ...others], event)
    : mailJobs(first, await hostsOf(first), event.type === "created" ? { ...event, inSeries: true } : event, { taken: await takenIn(db, first) });
  await runSoon(await db.$transaction(async (tx) => (!reminder || (await claimEnd(tx, reminder)) ? enqueue(tx, first.organizationId, jobs) : [])));
}

/** Länger dauert es auch bei 26 Terminen und einem langsamen Kalender nicht. Danach gilt der Vorgang als abgebrochen. */
const ABANDONED_AFTER_MS = 10 * 60_000;

/** Nach einem Absturz: Die Termine, die schon stehen, gelten, also erfahren alle Beteiligten davon. */
export async function tellSeries(seriesId: string, by: Actor, reminder: number) {
  const bookings = await db.booking.findMany({ where: { seriesId, status: "CONFIRMED" }, include: BOOKING_DETAILS });
  if (bookings.length) await tell(bookings, { type: "created", by }, reminder);
}

/**
 * Trägt alle Termine einer Serie ein. Was inzwischen belegt ist, fehlt danach, der Rest steht. Geht keiner, ist es derselbe
 * Fehler wie bei einem einzelnen Termin.
 */
export async function enterSeries(organizationId: string, starts: Date[], by: Actor, enter: (start: Date, seriesId: string) => Promise<BookingDetails>) {
  const seriesId = randomBytes(12).toString("hex");
  const [reminder] = await enqueue(db, organizationId, [{ kind: "series", payload: { seriesId, by }, delayMs: ABANDONED_AFTER_MS }]);
  const entered: BookingDetails[] = [];
  const failed: { start: Date; reason: unknown }[] = [];
  await inParallel(starts, AT_ONCE, async (start) => {
    try {
      entered.push(await enter(start, seriesId));
    } catch (reason) {
      if (!(reason instanceof CustomerError)) console.error("[serie] Termin nicht eingetragen", reason);
      failed.push({ start, reason });
    }
  });
  failed.sort((a, b) => a.start.getTime() - b.start.getTime());
  if (entered.length) await tell(entered, { type: "created", by }, reminder);
  else {
    await db.job.deleteMany({ where: { id: reminder } });
    throw failed[0].reason;
  }
  return { booking: entered.sort(inOrder)[0], missing: failed.map((f) => f.start) };
}

/** Sagt diesen Termin und alle späteren derselben Serie ab, soweit die Person sie ändern darf. Liefert, wie viele es waren. */
export async function cancelFollowing({ organizationId, seriesId, startTime }: BookingDetails, { by, role, reason }: { by: Actor & { userId: string }; role: string; reason?: string }) {
  const found = await db.booking.findMany({
    where: { organizationId, seriesId: seriesId ?? "", status: "CONFIRMED", startTime: { gte: startTime, gt: new Date() } },
    include: BOOKING_DETAILS,
  });
  const own = found.filter((b) => mayEdit(b, by.userId, role)).sort(inOrder);
  if (own.length < 2) {
    for (const { manageToken } of own) await cancelBooking(manageToken, { by, reason });
    return own.length;
  }
  const cancelled: BookingDetails[] = [];
  const errors: unknown[] = [];
  await inParallel(own, AT_ONCE, async ({ manageToken }) => {
    try {
      cancelled.push(await cancelBooking(manageToken, { by, reason, inSeries: true }));
    } catch (err) {
      errors.push(err);
    }
  });
  // Auch wenn es bei einem hakt: Wer von den anderen betroffen ist, muss es erfahren
  if (cancelled.length) await tell(cancelled, { type: "cancelled", by, reason: reason?.trim() || undefined });
  if (errors.length) throw errors[0];
  return cancelled.length;
}

/** Die festen Termine einer Serie, die jemand sehen darf, der früheste zuerst */
export const seriesOf = (access: Access, seriesId: string) =>
  db.booking.findMany({
    where: { ...visibleBookings(access), seriesId, status: "CONFIRMED" },
    select: { id: true, groupId: true, startTime: true, hostId: true, coHostIds: true },
    orderBy: { startTime: "asc" },
  });

export type CheckedDate = {
  free: boolean;
  /** Feiertag oder abwesend. Eintragen geht trotzdem, meistens ist es aber nicht gewollt. */
  note?: Both;
};

const BLOCK_MS = MAX_RANGE_DAYS * 86_400_000;

/** Sind die Gastgeber zu diesen Zeiten frei? Nur für die Anzeige: Beim Eintragen wird jeder Kalender noch einmal frisch gefragt. */
export async function checkDates(team: LoadedEventType, starts: Date[]): Promise<CheckedDate[]> {
  const et = atAnyTime(team);
  const people = (et.mode === "SINGLE" ? team.hosts.slice(0, 1) : team.hosts).map((h) => h.user);
  // Dieselben Abschnitte wie bei der Auswahl der Zeiten: So genügen auch für ein halbes Jahr wenige Abfragen pro Kalender
  const first = firstDayToLoad(Date.now());
  const blockOf = (start: Date): Interval => {
    const from = first + Math.floor((start.getTime() - first) / BLOCK_MS) * BLOCK_MS;
    return { start: new Date(from), end: new Date(from + BLOCK_MS) };
  };
  return Promise.all(
    starts.map(async (start) => {
      const end = new Date(start.getTime() + et.durationMin * 60_000);
      const offers = await getOffers(et, start, end, { cached: true, block: blockOf(start) });
      const [note] = people.flatMap((user) => {
        const reason = dayOff(user.schedule, dayInZone(start.getTime(), user.schedule?.timeZone ?? user.timeZone));
        return reason ? (people.length > 1 ? both(`${reason.de} (${user.name ?? user.email})`, `${reason.en} (${user.name ?? user.email})`) : reason) : [];
      });
      return { free: offers.length > 0, note };
    }),
  );
}
