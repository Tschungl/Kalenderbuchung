import type { Prisma } from "@prisma/client";
import type { Option } from "@/lib/absencePlan";
import { at, noteBooking } from "@/lib/activity";
import { fitsSchedule, mergeSpans, type Interval } from "@/lib/availability";
import { bookingsSharing, cleanupJobs, enterInCalendar, giveBackTurn, mailJobsForAll, reassignedEvent, seatsJob, takeTurn, type BookingDetails } from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { forgetBusy, getBusyCached } from "@/lib/busyCache";
import { NOT_DECLINED } from "@/lib/calendarSync";
import { getBusy } from "@/lib/calendar";
import { connectionOf, providerOf, targetOf } from "@/lib/calendarAccounts";
import { addMonths } from "@/lib/calendarGrid";
import { missingForVideo } from "@/lib/conference";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { calendarBusyUntil, sharing, takenIn } from "@/lib/group";
import { enqueue, enqueueAndRun, runSoon, webhookJobs } from "@/lib/jobs";
import { lock } from "@/lib/lock";
import { inParallel } from "@/lib/parallel";
import { bookingsByHost, occupancy, standIn, workingHours } from "@/lib/slots";
import { both, type Both } from "@/lib/texts/team";

/**
 * Einen Termin an jemand anderen aus dem Team übergeben, zum Beispiel bei Krankheit. Zeit, Buchungsnummer und der Link
 * des Kunden bleiben gleich. Kalender-Eintrag und Videokonferenz gehören danach der Person, die übernimmt. Ein
 * Gruppentermin wechselt immer als Ganzes, mit allen Buchungen.
 */

/** So viele Kalender werden gleichzeitig abgefragt */
const AT_ONCE = 20;
const MIN_MS = 60_000;

/** Alle aus dem Team außer der Person, die den Termin jetzt hat, auf Wunsch nur eine bestimmte */
const colleagues = ({ hostId, organizationId }: { hostId: string; organizationId: string }, only?: string) =>
  db.user.findMany({
    where: { AND: [{ id: { not: hostId } }, only === undefined ? {} : { id: only }], memberships: { some: { organizationId } } },
    include: { schedule: true, accounts: true, zoom: { select: { id: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
type Colleague = Awaited<ReturnType<typeof colleagues>>[number];

const nameOf = (person: { name: string | null; email: string | null }) => person.name ?? person.email ?? "–";

/** Wie gut jemand übernehmen kann, die besten zuerst */
type Fit = { rank: number; able: boolean; note: Both };
const FREE: Fit = { rank: 0, able: true, note: both("Hat Zeit", "Is free") };
const OUTSIDE: Fit = { rank: 1, able: true, note: both("Hat Zeit, aber außerhalb der eigenen Verfügbarkeit", "Is free, but outside their own availability") };
const BUSY: Fit = { rank: 2, able: false, note: both("Hat zu dieser Zeit schon etwas vor", "Already has something else at this time") };
const unable = (note: Both): Fit => ({ rank: 3, able: false, note });

const overlaps = (a: Interval) => (b: Interval) => b.start < a.end && b.end > a.start;

/**
 * Belegte Zeiten für viele Termine auf einmal: Jeder Kalender wird je Monat nur einmal abgefragt und darf ein paar Minuten
 * alt sein. Das ist nur für die Anzeige gedacht, beim Übergeben wird immer frisch gefragt.
 */
const byMonth: typeof getBusy = async (userId, from, to, ignore) => {
  const month = from.toISOString().slice(0, 7);
  const busy = await getBusyCached(userId, new Date(`${month}-01T00:00:00Z`), new Date(`${addMonths(month, 1)}-01T00:00:00Z`));
  // Ist die ganze Zeit des Termins belegt, kann es der Termin selbst sein, etwa in einem gemeinsamen Kalender. Dann genau nachsehen.
  const covered = ignore && mergeSpans(busy.map((b) => [b.start.getTime(), b.end.getTime()])).some(([start, end]) => start <= ignore.start.getTime() && end >= ignore.end.getTime());
  return covered ? getBusy(userId, from, to, ignore) : busy;
};

/**
 * Prüft für jede dieser Personen, ob sie zur Zeit des Termins kann. Arbeitszeiten, Puffer und Tageslimit sind nur ein
 * Hinweis: Wer übergibt, hat sich meist schon abgesprochen.
 */
async function fits(booking: BookingDetails, people: Colleague[], busyOf = getBusy): Promise<Map<string, Fit>> {
  const { startTime: start, endTime: end, eventType } = booking;
  const time = { start, end };
  const team = { ...eventType, organization: booking.organization, hosts: people.map((p) => standIn(p, eventType.id)) };
  const own = await occupancy(team, people.map((p) => p.id), start, end, { ignoreId: booking.id, ignoreGroup: booking.groupId ?? undefined });
  const [from, to] = [new Date(start.getTime() - eventType.bufferBeforeMin * MIN_MS), new Date(end.getTime() + eventType.bufferAfterMin * MIN_MS)];
  const fit = async (person: Colleague): Promise<Fit> => {
    const { state } = connectionOf(person);
    if (state === "missing" || state === "readonly") return unable(state === "missing" ? both("Kein Kalender verbunden", "No calendar connected") : both("Kalender nur lesbar", "Calendar is read-only"));
    const target = targetOf(person, person.accounts);
    const missing = booking.meetingUrl && missingForVideo(eventType, { zoom: !!person.zoom, provider: target ? providerOf(target.account) : "google" });
    if (missing) return unable(missing);
    const { busy, full } = own.get(person.id)!;
    if (busy.some(overlaps(time))) return BUSY;
    let calendar: Interval[];
    try {
      calendar = await busyOf(person.id, from, to, { ...time, eventId: booking.googleEventId, uid: booking.calendarUid });
    } catch (err) {
      console.error(`[übergabe] Kalender-Abfrage für ${person.id} fehlgeschlagen`, err);
      return unable(both("Der Kalender ist gerade nicht lesbar", "The calendar can’t be read at the moment"));
    }
    if (calendar.some(overlaps(time))) return BUSY;
    return fitsSchedule({ ...workingHours(person, start, end), busy: [...calendar, ...busy], full }, { ...time, ...eventType }) ? FREE : OUTSIDE;
  };
  const found = new Map<string, Fit>();
  await inParallel(people, AT_ONCE, async (p) => void found.set(p.id, await fit(p)));
  return found;
}

/** Wer den Termin übernehmen könnte: zuerst, wer Zeit hat, und davon zuerst, wer solche Termine ohnehin annimmt */
export const candidatesFor = async (booking: BookingDetails): Promise<Option[]> => (await rank([booking], getBusy)).get(booking.id)!;

/** Wie candidatesFor für viele Termine derselben Person, nach der Kennung der Buchung */
export const candidatesForAll = (bookings: BookingDetails[]) => rank(bookings, byMonth);

async function rank(bookings: BookingDetails[], busyOf: typeof getBusy): Promise<Map<string, Option[]>> {
  const ranked = new Map<string, Option[]>();
  if (!bookings.length) return ranked;
  const [people, hosts] = await Promise.all([
    colleagues(bookings[0]),
    db.eventTypeHost.findMany({ where: { eventTypeId: { in: bookings.map((b) => b.eventTypeId) } }, select: { eventTypeId: true, userId: true } }),
  ]);
  const sameName = (name: string) => people.filter((p) => nameOf(p) === name).length > 1;
  await inParallel(bookings, AT_ONCE, async (booking) => {
    const usual = new Set(hosts.filter((h) => h.eventTypeId === booking.eventTypeId).map((h) => h.userId));
    // Bei einem Meeting-Typ mit nur einem Gastgeber sagt es nichts aus, dass die anderen dort nicht eingetragen sind
    const others = [...usual].some((id) => id !== booking.hostId);
    const found = await fits(booking, people, busyOf);
    const options = people.map((p) => {
      const { rank, able, note } = found.get(p.id)!;
      const unusual = able && others && !usual.has(p.id);
      return { rank, id: p.id, name: sameName(nameOf(p)) ? `${nameOf(p)}, ${p.email}` : nameOf(p), able, note: unusual ? both(`${note.de}, macht solche Termine sonst nicht`, `${note.en}, doesn’t usually take these appointments`) : note, free: rank === FREE.rank, usual: usual.has(p.id) };
    });
    options.sort((a, b) => a.rank - b.rank || Number(b.usual) - Number(a.usual));
    ranked.set(booking.id, options.map(({ rank: _, ...option }) => option));
  });
  return ranked;
}

/** Nur wer allein für einen Termin zuständig ist, kann ihn abgeben. */
export const hasOneHost = ({ coHostIds, eventType }: { coHostIds: string[]; eventType: { mode: BookingDetails["eventType"]["mode"] } }) =>
  coHostIds.length === 0 && eventType.mode !== "COLLECTIVE";

/** Warum sich ein Termin gerade nicht übergeben lässt. `null`: Es geht. */
export async function obstacleFor(booking: BookingDetails): Promise<Both | null> {
  if (booking.status === "PENDING") return both("Diese Anfrage ist noch nicht bestätigt.", "This request has not been confirmed yet.");
  if (booking.status !== "CONFIRMED") return both("Dieser Termin wurde schon abgesagt oder verschoben.", "This appointment has already been cancelled or rescheduled.");
  if (booking.startTime <= new Date()) return both("Dieser Termin hat schon begonnen.", "This appointment has already started.");
  if (!hasOneHost(booking)) return both("Bei diesem Termin sind mehrere Gastgeber dabei. Er lässt sich nur verschieben oder absagen.", "This appointment has several hosts. It can only be rescheduled or cancelled.");
  // Sonst fiele der Termin mit der Zusage an die bisherige Person zurück
  const sameEntry = await db.booking.findMany({ where: sharing(booking), select: { id: true } });
  const open = await db.booking.count({ where: { rescheduledFromId: { in: sameEntry.map((b) => b.id) }, status: "PENDING" } });
  return open ? both("Der Kunde hat für diesen Termin eine andere Zeit angefragt. Beantworte zuerst die Anfrage.", "The customer has requested another time for this appointment. Answer the request first.") : null;
}

const changed = () => new UserError("Dieser Termin wurde inzwischen geändert. Lade die Seite bitte neu.", "This appointment has been changed in the meantime. Please reload the page.");

/** Übergibt den Termin. Alle Beteiligten bekommen eine Mail, `note` liest nur, wer übernimmt. */
export async function handOver(booking: BookingDetails, toId: string, by: Actor, note?: string): Promise<BookingDetails> {
  const obstacle = await obstacleFor(booking);
  if (obstacle) throw new UserError(obstacle);
  const [person] = await colleagues(booking, toId);
  if (!person) throw new UserError("Wähle aus, wer den Termin übernimmt.", "Choose who takes over the appointment.");
  const refuse = (fit: Fit) => new UserError(`${nameOf(person)} kann diesen Termin nicht übernehmen: ${fit.note.de}.`, `${nameOf(person)} can’t take over this appointment: ${fit.note.en}.`);
  const fit = (await fits(booking, [person])).get(person.id)!;
  if (!fit.able) throw refuse(fit);

  // Nur was noch so ist, wie es auf der Seite stand
  const { id, groupId, hostId, startTime, endTime, googleEventId } = booking;
  const current: Prisma.BookingWhereInput = { ...sharing(booking), status: "CONFIRMED", hostId, startTime, endTime, googleEventId };
  const reserved = { ...current, coHostIds: { equals: [person.id] } };
  // Bis der neue Eintrag steht, gehört der Termin beiden: Niemand bucht die Zeit, und geht etwas schief, gilt der alte weiter
  await db.$transaction(async (tx) => {
    await lock(tx, groupId && booking.eventTypeId, [person.id]);
    const booked = (await bookingsByHost([person.id], startTime, endTime, { ignoreId: id, ignoreGroup: groupId ?? undefined, client: tx })).get(person.id)!;
    if (booked.some(overlaps({ start: startTime, end: endTime }))) throw refuse(BUSY);
    const { count } = await tx.booking.updateMany({ where: { ...current, coHostIds: { isEmpty: true } }, data: { coHostIds: [person.id], calendarBusyUntil: groupId ? calendarBusyUntil() : null } });
    if (!count) throw changed();
  });

  const taken: BookingDetails = { ...booking, hostId: person.id, host: person };
  let entry: Awaited<ReturnType<typeof enterInCalendar>> | undefined;
  let jobIds: number[];
  try {
    const before = await takenIn(db, booking);
    entry = await enterInCalendar(taken, { linkNeeded: !!booking.meetingUrl });
    const change = { ...entry, hostId: person.id, hostWished: false, coHostIds: [], ...NOT_DECLINED, calendarGoneAt: null, calendarGoneMailedAt: null, calendarBusyUntil: null };
    Object.assign(taken, change);
    const newVideoLink = !!taken.meetingUrl && taken.meetingUrl !== booking.meetingUrl;
    jobIds = await db.$transaction(async (tx) => {
      if (groupId) await lock(tx, booking.eventTypeId);
      const { count } = await tx.booking.updateMany({ where: reserved, data: change });
      if (!count) throw changed();
      await giveBackTurn(tx, booking);
      await takeTurn(tx, taken);
      const bookings = await bookingsSharing(booking, tx);
      return enqueue(tx, booking.organizationId, [
        ...mailJobsForAll(bookings, [person], { type: "handedOver", from: booking.host, by, note, newVideoLink }),
        ...(await webhookJobs(tx, booking.organizationId, bookings.map((b) => reassignedEvent(b, hostId)))),
        ...cleanupJobs(booking),
        // Während der neue Eintrag entstand, hat jemand abgesagt
        ...(groupId && (await takenIn(tx, booking)) !== before ? [seatsJob(groupId, booking)] : []),
      ]);
    });
  } catch (err) {
    await db.booking.updateMany({ where: { ...sharing(booking), hostId, coHostIds: { equals: [person.id] } }, data: { coHostIds: [], calendarBusyUntil: null } });
    if (entry) await enqueueAndRun(booking.organizationId, cleanupJobs(taken));
    throw err;
  }
  for (const host of [hostId, person.id]) forgetBusy(host);
  await runSoon(jobIds);
  await noteBooking(booking, by, both(`hat den Termin am ${at(startTime)} von {0} an {1} übergeben`, `handed over the appointment on ${at(startTime)} from {0} to {1}`), [hostId, person.id]);
  return taken;
}
