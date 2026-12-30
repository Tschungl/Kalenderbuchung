import { BOOKING_DETAILS, IN_DOUBT_MS, begin, complete, leaveJobs, takeBack, type BookingDetails, type Started, type Unfinished } from "@/lib/bookingEffects";
import { possiblePlace } from "@/lib/calendar";
import { db } from "@/lib/db";
import { othersIn } from "@/lib/group";
import { enqueue, runSoon, type NewJob } from "@/lib/jobs";
import { CustomerError } from "@/lib/texts/errors";

/**
 * Buchungen, bei denen die App mittendrin abgestürzt ist, zum Beispiel bei einem Stromausfall: Die Zeit ist reserviert, aber
 * im Kalender steht noch nichts, und niemand hat eine Mail bekommen. `begin` in src/lib/bookingEffects.ts hinterlässt dafür
 * vor jeder Buchung einen Auftrag. Läuft alles glatt, verschwindet er Sekunden später wieder.
 */

/** So viele Anläufe bekommt der Kalender, zusammen eine knappe halbe Stunde. Danach wird die Zeit wieder frei. */
const MAX_ATTEMPTS = 4;

const find = async (id?: string) => (id ? await db.booking.findUnique({ where: { id }, include: BOOKING_DETAILS }) : null);

/** Räumt weg, was der abgebrochene Anlauf im Kalender und bei Zoom vielleicht noch angelegt hat */
async function remains({ hostId, requestId, start, end, inSeries, zoom, again }: Unfinished, delayMs?: number): Promise<NewJob[]> {
  const place = await possiblePlace(hostId, { requestId, start: new Date(start), end: new Date(end) });
  return [
    ...(place ? [{ kind: "calendar" as const, payload: { ...place, quiet: inSeries }, delayMs }] : []),
    // Das Meeting eines Termins, der schon einmal feststand, gilt weiter
    ...(zoom && !again ? [{ kind: "zoom" as const, payload: { userId: hostId, meetingId: zoom.meetingId } }] : []),
  ];
}

/**
 * Bringt einen unterbrochenen Termin zu Ende. Klappt das auf Dauer nicht, ist es, als hätte ihn niemand gebucht.
 * `waiting`: Der Kunde wartet gerade auf die Antwort. Klappt es dann nicht, ist es gleich vorbei, damit die Fehlermeldung stimmt.
 */
export async function finishBooking(work: Unfinished, jobId: number, attempts: number, waiting = false): Promise<void> {
  const [booking, replaces] = await Promise.all([find(work.bookingId), find(work.replacesId)]);
  if (!booking) return;
  // Inzwischen abgesagt, verschoben oder übergeben: Darum hat sich gekümmert, wer es war. Übrig ist nur, was vorher entstand.
  if (booking.status !== "CONFIRMED" || booking.googleEventId) {
    const jobs = [...(await remains(work)), ...(replaces?.status === "CANCELLED" ? await leaveJobs(db, replaces) : [])];
    return runSoon(await replaceJob(jobId, booking.organizationId, jobs));
  }
  // Zu einem Gruppentermin können inzwischen andere dazugekommen sein, die schon eine Zusage haben
  const alone = !(await othersIn(db, booking));
  const hopeless = attempts >= MAX_ATTEMPTS || booking.startTime <= new Date();
  if (hopeless && alone) return void (await takeBack(booking, { ...work, jobId }, await remains(work)));
  console.warn(`[buchung] ${booking.id} wurde unterbrochen und kommt jetzt in den Kalender`);
  const same = booking.hostId === work.hostId && booking.startTime.toISOString() === work.start;
  const started = same ? { ...work, jobId } : await beginAgain(booking, work, jobId);
  try {
    await complete(booking, started, { replaces: replaces ?? undefined, retries: true });
  } catch (err) {
    // Bei diesem Anlauf kann noch ein Zoom-Meeting entstanden sein, und der Eintrag im Kalender kommt vielleicht erst noch
    const left = waiting && alone ? await db.job.findUnique({ where: { id: started.jobId } }) : null;
    const now = left?.payload as Unfinished | undefined;
    if (now) await takeBack(booking, { ...now, jobId: started.jobId }, await remains(now, IN_DOUBT_MS));
    throw err;
  }
}

const replaceJob = (jobId: number, organizationId: string, jobs: NewJob[]) =>
  db.$transaction(async (tx) => {
    await tx.job.deleteMany({ where: { id: jobId } });
    return enqueue(tx, organizationId, jobs);
  });

/** Hat der Termin inzwischen eine andere Zeit, passt der alte Eintrag nicht mehr. Er verschwindet, und ein neuer entsteht. */
async function beginAgain(booking: BookingDetails, work: Unfinished, jobId: number): Promise<Started> {
  const jobs = await remains({ ...work, zoom: undefined });
  const { by, approvedBy, inSeries, replacesId, again, zoom } = work;
  return db.$transaction(async (tx) => {
    await tx.job.deleteMany({ where: { id: jobId } });
    await enqueue(tx, booking.organizationId, jobs);
    return begin(tx, booking, { by, approvedBy, inSeries, replacesId, again, zoom });
  });
}

/**
 * Kommt dieselbe Anfrage noch einmal, gilt der Termin vom ersten Mal. Ist die App damals abgestürzt, wird er jetzt fertig,
 * damit der Kunde gleich die Bestätigung sieht. Versucht es gerade auch der Minutentakt, schadet das nicht: Beide nehmen
 * denselben Eintrag im Kalender, und nur einer verschickt die Mails.
 */
export async function finishNow(booking: BookingDetails): Promise<BookingDetails> {
  const [job] = await db.$queryRaw<{ id: number; payload: unknown }[]>`SELECT "id", "payload" FROM "Job" WHERE "kind" = 'finish' AND "payload"->>'bookingId' = ${booking.id}`;
  if (!job) return booking;
  try {
    await finishBooking(job.payload as Unfinished, job.id, 0, true);
  } catch (err) {
    // Gibt es den Termin danach trotzdem noch, war der Minutentakt gerade schneller, oder es kommen schon andere dazu
    const left = await find(booking.id);
    if (left?.status === "CONFIRMED" || left?.status === "PENDING") return left;
    if (err instanceof CustomerError) throw err;
    console.error(`[buchung] ${booking.id} kommt auch beim zweiten Mal nicht in den Kalender`, err);
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
  const finished = await find(booking.id);
  if (!finished) throw new CustomerError((tx) => tx.calendarFailed, 502);
  return finished;
}
