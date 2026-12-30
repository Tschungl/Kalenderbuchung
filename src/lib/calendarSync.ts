import type { Booking, Prisma } from "@prisma/client";
import { IN_CALENDAR, at, note } from "@/lib/activity";
import { appUrl } from "@/lib/appUrl";
import { begin, bookingsSharing, cleanupJobs, complete, movedJobs, type BookingDetails } from "@/lib/bookingEffects";
import { forgetBusy } from "@/lib/busyCache";
import { findCalendarEvent, placeOf } from "@/lib/calendar";
import { demoCalendar } from "@/lib/calendarAccounts";
import { CalendarProblem } from "@/lib/calendarProblems";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import type { EventTime } from "@/lib/google";
import { OLDEST_FIRST, calendarBusyUntil, sharing } from "@/lib/group";
import { enqueue, enqueueAndRun, runSoon, type NewJob } from "@/lib/jobs";
import { lock } from "@/lib/lock";
import { formatDateTime } from "@/lib/mail";
import { renderMail } from "@/lib/mailLayout";
import { inParallel } from "@/lib/parallel";

/**
 * Abgleich mit dem Kalender: Gastgeber verschieben und löschen Termine auch direkt bei Google oder Outlook.
 *
 * - Verschoben: Die neue Zeit gilt, und alle Beteiligten bekommen sie per Mail.
 * - Gelöscht: Ob der Termin ausfällt, entscheidet der Gastgeber. Von selbst abgesagt wird nie, denn vielleicht war
 *   es ein Versehen. Bis zur Entscheidung gehen keine Erinnerungen raus.
 *
 * Bei Gruppenterminen teilen sich alle Buchungen einen Eintrag. Nachgesehen wird einmal, und was sich ändert, gilt für alle.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Je näher ein Termin rückt, desto öfter wird nachgesehen */
const INTERVALS = [
  { within: DAY, every: 10 * MIN },
  { within: 7 * DAY, every: HOUR },
  { within: 1000 * DAY, every: 12 * HOUR },
];
/** So lange bleibt Zeit, eine Änderung im Kalender zu korrigieren, bevor jemand davon erfährt */
const SETTLE_MS = 5 * MIN;
/** Vor einer Erinnerung wird noch einmal nachgesehen, wenn der letzte Blick länger her ist */
const FRESH_MS = 2 * MIN;
/** Länger hält ein Durchlauf den Minutentakt nicht auf. Was übrig bleibt, kommt in der nächsten Minute dran. */
const MAX_RUN_MS = 20_000;
const HOSTS_AT_ONCE = 5;
/** Mehr gleichzeitige Anfragen an dasselbe Postfach weist Outlook ab */
const PER_HOST_AT_ONCE = 4;
const MAX_PER_HOST = 100;

/** Kommende Termine, die in einem echten Kalender stehen. Was die App dort gerade selbst ändert, bleibt außen vor. */
const upcoming = (now: Date) =>
  ({
    status: "CONFIRMED",
    startTime: { gt: now },
    googleEventId: { not: null },
    NOT: { googleEventId: { startsWith: "demo-" } },
    AND: { OR: [{ calendarBusyUntil: null }, { calendarBusyUntil: { lt: now } }] },
  }) satisfies Prisma.BookingWhereInput;

/** Termine, bei denen der letzte Blick in den Kalender lange genug her ist. `share`: schon nach diesem Teil der Zeit */
const due = (now: Date, share = 1): Prisma.BookingWhereInput => ({
  ...upcoming(now),
  OR: [
    { calendarCheckedAt: null },
    ...INTERVALS.map(({ within, every }) => ({ startTime: { lt: new Date(now.getTime() + within) }, calendarCheckedAt: { lte: new Date(now.getTime() - every * share) } })),
  ],
});

type Run = {
  /** Ohne Angabe für alle Organisationen */
  organizationId?: string;
  now?: Date;
};

/** Übernimmt, was in den Kalendern verschoben oder gelöscht wurde. Liefert die Anzahl der Änderungen. */
export async function syncCalendars({ organizationId, now = new Date() }: Run = {}): Promise<number> {
  let changes = 0;
  await forEachHost({ ...due(now), organizationId }, async (hostId, until) => {
    // Was ohnehin bald dran wäre, kommt gleich mit, damit mehrere Änderungen zusammen auffallen
    const { changed } = await compare({ ...due(now, 0.5), hostId }, now, until);
    changes += changed;
    // Wer einen Termin löscht oder verschiebt, tut das oft gleich mit mehreren
    if (changed) changes += (await compare({ ...upcoming(now), hostId, calendarCheckedAt: { lt: now } }, now, until)).changed;
  });
  return changes;
}

/**
 * Sieht vor einer Erinnerung noch einmal nach, damit sie die richtige Zeit nennt. Liefert Termine, die gerade erst
 * verschoben wurden: Ihre Erinnerung muss noch warten.
 */
export async function recheck(bookingIds: string[], now: Date): Promise<string[]> {
  const waiting: string[] = [];
  const where = { ...upcoming(now), id: { in: bookingIds }, OR: [{ calendarCheckedAt: null }, { calendarCheckedAt: { lt: new Date(now.getTime() - FRESH_MS) } }] };
  await forEachHost(where, async (hostId, until) => {
    waiting.push(...(await compare({ ...where, hostId }, now, until)).waiting);
  });
  return waiting;
}

/** Arbeitet die Gastgeber ab, zu denen es passende Termine gibt. Wer den nächsten Termin hat, kommt zuerst dran. */
async function forEachHost(where: Prisma.BookingWhereInput, work: (hostId: string, until: number) => Promise<void>) {
  if (demoCalendar()) return;
  const until = Date.now() + MAX_RUN_MS;
  const hosts = await db.booking.groupBy({ by: ["hostId"], where, orderBy: { _min: { startTime: "asc" } } });
  await inParallel(
    hosts,
    HOSTS_AT_ONCE,
    async ({ hostId }) => {
      await work(hostId, until).catch((err) => console.error(`[abgleich] Termine von ${hostId} nicht verglichen`, err));
    },
    until,
  );
}

const ENTRY = {
  id: true, groupId: true, eventTypeId: true, hostId: true, startTime: true, endTime: true,
  googleEventId: true, calendarProvider: true, calendarAccountId: true, calendarId: true, calendarGoneAt: true,
} satisfies Prisma.BookingSelect;
type Entry = Pick<Booking, keyof typeof ENTRY>;

/** Vergleicht Termine eines Gastgebers mit seinem Kalender */
async function compare(where: Prisma.BookingWhereInput, now: Date, until: number) {
  const entries = await db.booking.findMany({ where, select: ENTRY, orderBy: { startTime: "asc" }, distinct: ["googleEventId"], take: MAX_PER_HOST });
  const found: Record<Outcome, Entry[]> = { same: [], changed: [], waiting: [] };
  await inParallel(entries, PER_HOST_AT_ONCE, async (b) => void found[await check(b, now)].push(b), until);
  const checked = (list: Entry[], calendarCheckedAt: Date | null) => db.booking.updateManyAndReturn({ where: { OR: list.map(sharing) }, data: { calendarCheckedAt }, select: { id: true } });
  await checked([...found.same, ...found.changed], now);
  // Gleich in der nächsten Minute noch einmal
  const waiting = found.waiting.length ? await checked(found.waiting, null) : [];
  return { changed: found.changed.length, waiting: waiting.map((b) => b.id) };
}

/** `waiting`: Im Kalender steht seit eben eine andere Zeit, vielleicht wird noch geschoben */
type Outcome = "same" | "changed" | "waiting";

async function check(b: Entry, now: Date): Promise<Outcome> {
  let found: EventTime | null;
  try {
    found = await findCalendarEvent(placeOf(b)!);
  } catch (err) {
    // Eine Störung ist beim nächsten Blick meist vorbei. Auf getrennte Konten weist calendarCheck.ts hin.
    if (!(err instanceof CalendarProblem)) console.warn(`[abgleich] Termin ${b.id} nicht verglichen:`, err instanceof Error ? err.message : err);
    return "same";
  }
  // Geändert wird nur, was noch so ist wie eben gelesen
  const current: Prisma.BookingWhereInput = { ...sharing(b), status: "CONFIRMED", googleEventId: b.googleEventId };
  if (!found) {
    const { count } = await db.booking.updateMany({ where: { ...current, calendarGoneAt: null }, data: { calendarGoneAt: now } });
    return count ? "changed" : "same";
  }
  // Im Kalender aus dem Papierkorb geholt
  if (b.calendarGoneAt) await db.booking.updateMany({ where: current, data: { calendarGoneAt: null, calendarGoneMailedAt: null } });
  const { start, end, changedAt } = found;
  // Ein ganztägiger Eintrag hat keine Uhrzeit, dann bleibt es bei der vereinbarten
  if (!start || !end || (start.getTime() === b.startTime.getTime() && end.getTime() === b.endTime.getTime())) return "same";
  if (changedAt && now.getTime() - changedAt.getTime() < SETTLE_MS) return "waiting";
  return (await adopt(b, start, end, now)) ? "changed" : "same";
}

/** Übernimmt die Zeit aus dem Kalender und sagt allen Beteiligten Bescheid. */
async function adopt(old: Entry, startTime: Date, endTime: Date, now: Date) {
  const done = await db.$transaction(async (tx) => {
    if (old.groupId) await lock(tx, old.eventTypeId);
    const { count } = await tx.booking.updateMany({
      where: { ...sharing(old), status: "CONFIRMED", googleEventId: old.googleEventId, startTime: old.startTime, endTime: old.endTime },
      data: { startTime, endTime },
    });
    if (!count) return null;
    const bookings = await bookingsSharing(old, tx);
    // Eine andere Dauer oder ein Eintrag im Nachhinein geht nur den Kalender des Gastgebers etwas an
    const moved = startTime.getTime() !== old.startTime.getTime();
    const jobs = moved ? await movedJobs(tx, bookings, old.startTime, { inCalendar: true, now, tell: startTime > now }) : [];
    return { first: bookings[0], moved, jobIds: await enqueue(tx, bookings[0].organizationId, jobs) };
  });
  if (!done) return false;
  const { first, moved, jobIds } = done;
  for (const id of [first.hostId, ...first.coHostIds]) forgetBusy(id);
  await runSoon(jobIds);
  if (moved) await note(first.organizationId, IN_CALENDAR, { area: "termine", text: `wurde der Termin vom ${at(old.startTime)} auf den ${at(startTime)} verschoben`, bookingId: old.groupId ?? old.id });
  return true;
}

type Gone = Prisma.BookingGetPayload<{ include: { eventType: true; attendees: true; host: true } }>;

/** Fragt Gastgeber per Mail, was mit gelöschten Terminen werden soll. Alles aus den letzten Minuten steht in einer Mail. */
export async function askAboutGone({ organizationId: only, now = new Date() }: Run = {}): Promise<number> {
  const open = { ...upcoming(now), organizationId: only, calendarGoneAt: { lte: new Date(now.getTime() - SETTLE_MS) }, calendarGoneMailedAt: null } satisfies Prisma.BookingWhereInput;
  const groups = await db.booking.groupBy({ by: ["organizationId", "hostId"], where: open });
  let asked = 0;
  for (const { organizationId, hostId } of groups) {
    const jobIds = await db.$transaction(async (tx) => {
      const gone = await tx.booking.updateManyAndReturn({ where: { ...open, organizationId, hostId }, data: { calendarGoneMailedAt: now }, select: { id: true } });
      const all = await tx.booking.findMany({ where: { id: { in: gone.map((b) => b.id) } }, include: { eventType: true, attendees: true, host: true }, orderBy: [{ startTime: "asc" }, ...OLDEST_FIRST] });
      // Zu einem Gruppentermin wird nur einmal gefragt
      const bookings = [...new Map(all.reverse().map((b) => [b.groupId ?? b.id, b])).values()].reverse();
      asked += bookings.length;
      return enqueue(tx, organizationId, question(bookings));
    });
    await runSoon(jobIds);
  }
  return asked;
}

function question(bookings: Gone[]): NewJob[] {
  const [first] = bookings;
  const host = first?.host;
  if (!host?.email) return [];
  const customer = (b: Gone) => (b.attendees.find((a) => !a.isGuest) ?? b.attendees[0])?.name ?? "Unbekannt";
  const what = (b: Gone) => (b.groupId ? b.eventType.title : `${b.eventType.title} mit ${customer(b)}`);
  const when = (b: Gone) => formatDateTime(b.startTime, host.timeZone);
  const one = bookings.length === 1;
  const mail = renderMail({
    subject: one ? `Im Kalender gelöscht: ${what(first)} am ${when(first)}` : `${bookings.length} Termine sind im Kalender gelöscht`,
    title: one ? "Fällt dieser Termin aus?" : "Fallen diese Termine aus?",
    greeting: host.name ? `Hallo ${host.name},` : "Hallo,",
    paragraphs: !one
      ? ["diese Termine stehen nicht mehr in deinem Kalender. Gebucht sind sie aber noch, und die Kunden rechnen weiter damit."]
      : first.groupId
        ? [`der Gruppentermin „${first.eventType.title}“ steht nicht mehr in deinem Kalender. Gebucht ist er aber noch, und die Teilnehmer rechnen weiter damit.`]
        : [`der Termin „${first.eventType.title}“ mit ${customer(first)} steht nicht mehr in deinem Kalender. Gebucht ist er aber noch, und ${customer(first)} rechnet weiter damit.`],
    facts: bookings.map((b) => ({ label: when(b), value: what(b) })),
    action: { label: "Jetzt entscheiden", href: `${appUrl()}/dashboard` },
    note: "Dort kannst du absagen, wieder eintragen oder angeben, dass es dabei bleibt. Bis dahin gehen keine Erinnerungen raus.",
  });
  return [{ kind: "mail", payload: { to: host.email, ...mail }, expiresAt: bookings.at(-1)!.startTime }];
}

const settled = () => new UserError("Dieser Termin wurde inzwischen geändert. Lade die Seite bitte neu.");

/** Legt den Eintrag im Kalender noch einmal an. Kunde und Gäste erfahren, dass der Termin stattfindet. */
export async function putBack(booking: BookingDetails) {
  if (booking.startTime <= new Date()) throw new UserError("Dieser Termin hat schon begonnen.");
  const { calendarGoneAt, calendarGoneMailedAt, googleEventId, zoomMeetingId, meetingUrl } = booking;
  const started = await db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({
      where: { ...sharing(booking), status: "CONFIRMED", googleEventId, calendarGoneAt: { not: null } },
      data: { googleEventId: null, calendarGoneAt: null, calendarGoneMailedAt: null, calendarBusyUntil: booking.groupId ? calendarBusyUntil() : null },
    });
    if (!count) throw settled();
    return begin(tx, booking, {
      again: { googleEventId, calendarGoneAt: calendarGoneAt?.toISOString() ?? null, calendarGoneMailedAt: calendarGoneMailedAt?.toISOString() ?? null },
      zoom: zoomMeetingId && meetingUrl ? { meetingId: zoomMeetingId, joinUrl: meetingUrl } : undefined,
    });
  });
  const restored = await complete({ ...booking }, started);
  // Der Meeting-Typ findet inzwischen woanders statt als bei Zoom
  if (booking.zoomMeetingId && restored.zoomMeetingId !== booking.zoomMeetingId) await enqueueAndRun(booking.organizationId, cleanupJobs({ ...booking, googleEventId: null }));
  return restored;
}

/** Der Termin findet auch ohne Eintrag im Kalender statt. */
export async function keepWithoutEntry(booking: Pick<Booking, "id" | "groupId">) {
  const { count } = await db.booking.updateMany({
    where: { ...sharing(booking), status: "CONFIRMED", calendarGoneAt: { not: null } },
    data: { googleEventId: null, calendarUid: null, calendarGoneAt: null, calendarGoneMailedAt: null },
  });
  if (!count) throw settled();
}
