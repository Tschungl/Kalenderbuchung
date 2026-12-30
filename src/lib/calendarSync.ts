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
import { hello } from "@/lib/personalMail";
import { both, teamTexts, type T } from "@/lib/texts/team";

/**
 * Abgleich mit dem Kalender: Gastgeber verschieben und löschen Termine auch direkt bei Google oder Outlook.
 *
 * - Verschoben: Die neue Zeit gilt, und alle Beteiligten bekommen sie per Mail.
 * - Gelöscht: Ob der Termin ausfällt, entscheidet der Gastgeber. Von selbst abgesagt wird nie, denn vielleicht war
 *   es ein Versehen. Bis zur Entscheidung gehen keine Erinnerungen raus.
 * - Der Kunde sagt in seinem eigenen Kalender ab: Auch dann entscheidet der Gastgeber. Absagen von Gästen zählen nicht.
 *
 * Bei Gruppenterminen teilen sich alle Buchungen einen Eintrag. Nachgesehen wird einmal, und was sich ändert, gilt für alle.
 * Kunden stehen dort nicht im Eintrag, sie können ihn also auch nicht absagen.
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
  calendarDeclinedAt: true, calendarDeclineKept: true, organizationId: true, attendees: { select: { email: true, isGuest: true } },
} satisfies Prisma.BookingSelect;
type Entry = Prisma.BookingGetPayload<{ select: typeof ENTRY }>;

const customerOf = <A extends { isGuest: boolean }>({ attendees }: { attendees: A[] }) => attendees.find((a) => !a.isGuest) ?? attendees[0];
/** Von einer Absage im Kalender des Kunden ist nichts mehr vermerkt */
export const NOT_DECLINED = { calendarDeclinedAt: null, calendarDeclineMailedAt: null, calendarDeclineKept: false };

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
  const unmoved: Outcome = (await noticeDecline(b, found.declined, current, now)) ? "changed" : "same";
  const { start, end, changedAt } = found;
  // Ein ganztägiger Eintrag hat keine Uhrzeit, dann bleibt es bei der vereinbarten
  if (!start || !end || (start.getTime() === b.startTime.getTime() && end.getTime() === b.endTime.getTime())) return unmoved;
  if (changedAt && now.getTime() - changedAt.getTime() < SETTLE_MS) return "waiting";
  return (await adopt(b, start, end, now)) ? "changed" : unmoved;
}

/** Merkt sich, ob der Kunde den Termin in seinem eigenen Kalender abgesagt hat. Liefert true, wenn das neu ist. */
async function noticeDecline(b: Entry, declined: string[] = [], current: Prisma.BookingWhereInput, now: Date) {
  const email = !b.groupId && customerOf(b)?.email?.toLowerCase();
  if (!email || !declined.some((address) => address.toLowerCase() === email)) {
    // Doch wieder zugesagt, oder die Antwort galt noch der alten Zeit
    if (b.calendarDeclinedAt || b.calendarDeclineKept) await db.booking.updateMany({ where: current, data: NOT_DECLINED });
    return false;
  }
  if (b.calendarDeclinedAt || b.calendarDeclineKept) return false;
  const { count } = await db.booking.updateMany({ where: { ...current, calendarDeclinedAt: null, calendarDeclineKept: false }, data: { calendarDeclinedAt: now } });
  if (count) await note(b.organizationId, IN_CALENDAR, { area: "termine", text: both(`hat der Kunde den Termin am ${at(b.startTime)} abgesagt`, `the customer cancelled the appointment on ${at(b.startTime)}`), bookingId: b.id });
  return count > 0;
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
  if (moved) await note(first.organizationId, IN_CALENDAR, { area: "termine", text: both(`wurde der Termin vom ${at(old.startTime)} auf den ${at(startTime)} verschoben`, `the appointment on ${at(old.startTime)} was moved to ${at(startTime)}`), bookingId: old.groupId ?? old.id });
  return true;
}

type Asked = Prisma.BookingGetPayload<{ include: { eventType: true; attendees: true; host: true } }>;

/** Fragt Gastgeber per Mail, was mit gelöschten Terminen werden soll. */
export function askAboutGone({ organizationId, now = new Date() }: Run = {}): Promise<number> {
  const open = { calendarGoneAt: { lte: new Date(now.getTime() - SETTLE_MS) }, calendarGoneMailedAt: null };
  return askHosts({ ...upcoming(now), ...open, organizationId }, { calendarGoneMailedAt: now }, aboutGone);
}

/** Fragt Gastgeber per Mail, was mit Terminen werden soll, die der Kunde in seinem Kalender abgesagt hat. */
export function askAboutDeclined({ organizationId, now = new Date() }: Run = {}): Promise<number> {
  // Steht der Termin auch beim Gastgeber nicht mehr, ist danach schon gefragt
  const open = { calendarDeclinedAt: { lte: new Date(now.getTime() - SETTLE_MS) }, calendarDeclineMailedAt: null, calendarGoneAt: null };
  return askHosts({ ...upcoming(now), ...open, organizationId }, { calendarDeclineMailedAt: now }, aboutDeclined);
}

/** Schickt jedem Gastgeber eine Mail zu allen Terminen, bei denen seine Antwort fehlt. `asked` vermerkt, dass gefragt wurde. */
async function askHosts(open: Prisma.BookingWhereInput, asked: Prisma.BookingUpdateManyMutationInput, question: Ask): Promise<number> {
  const groups = await db.booking.groupBy({ by: ["organizationId", "hostId"], where: open });
  let count = 0;
  for (const { organizationId, hostId } of groups) {
    const jobIds = await db.$transaction(async (tx) => {
      const marked = await tx.booking.updateManyAndReturn({ where: { ...open, organizationId, hostId }, data: asked, select: { id: true } });
      const all = await tx.booking.findMany({ where: { id: { in: marked.map((b) => b.id) } }, include: { eventType: true, attendees: true, host: true }, orderBy: [{ startTime: "asc" }, ...OLDEST_FIRST] });
      // Zu einem Gruppentermin wird nur einmal gefragt
      const bookings = [...new Map(all.reverse().map((b) => [b.groupId ?? b.id, b])).values()].reverse();
      count += bookings.length;
      return enqueue(tx, organizationId, questionMail(bookings, question));
    });
    await runSoon(jobIds);
  }
  return count;
}

type Question = { subject: string; title: string; paragraph: string; note: string };

type Ask = (bookings: Asked[], host: Asked["host"], t: T) => Question;

const what = (b: Asked, t: T) => {
  const { title } = b.eventType;
  const name = customerOf(b)?.name ?? t("Unbekannt", "Unknown");
  return b.groupId ? title : t(`${title} mit ${name}`, `${title} with ${name}`);
};

function aboutGone(bookings: Asked[], { timeZone }: Asked["host"], t: T): Question {
  const [first] = bookings;
  const when = formatDateTime(first.startTime, timeZone, t.locale);
  const note = t("Dort kannst du absagen, wieder eintragen oder angeben, dass es dabei bleibt. Bis dahin gehen keine Erinnerungen raus.", "There you can cancel, put it back or say that it is still going ahead. No reminders will be sent until then.");
  if (bookings.length > 1) {
    return {
      subject: t(`${bookings.length} Termine sind im Kalender gelöscht`, `${bookings.length} appointments have been deleted in the calendar`),
      title: t("Fallen diese Termine aus?", "Are these appointments cancelled?"),
      paragraph: t("diese Termine stehen nicht mehr in deinem Kalender. Gebucht sind sie aber noch, und die Kunden rechnen weiter damit.", "These appointments are no longer in your calendar. But they are still booked, and the customers are still expecting them."),
      note,
    };
  }
  const name = customerOf(first)?.name ?? t("Unbekannt", "Unknown");
  return {
    subject: t(`Im Kalender gelöscht: ${what(first, t)} am ${when}`, `Deleted in the calendar: ${what(first, t)} on ${when}`),
    title: t("Fällt dieser Termin aus?", "Is this appointment cancelled?"),
    paragraph: first.groupId
      ? t(`der Gruppentermin „${first.eventType.title}“ steht nicht mehr in deinem Kalender. Gebucht ist er aber noch, und die Teilnehmer rechnen weiter damit.`, `The group appointment “${first.eventType.title}” is no longer in your calendar. But it is still booked, and the participants are still expecting it.`)
      : t(`der Termin „${first.eventType.title}“ mit ${name} steht nicht mehr in deinem Kalender. Gebucht ist er aber noch, und ${name} rechnet weiter damit.`, `The appointment “${first.eventType.title}” with ${name} is no longer in your calendar. But it is still booked, and ${name} is still expecting it.`),
    note,
  };
}

function aboutDeclined(bookings: Asked[], { timeZone }: Asked["host"], t: T): Question {
  const [first] = bookings;
  const when = formatDateTime(first.startTime, timeZone, t.locale);
  const note = t("Dort kannst du absagen oder angeben, dass es dabei bleibt. Bis dahin gehen keine Erinnerungen raus.", "There you can cancel or say that it is still going ahead. No reminders will be sent until then.");
  if (bookings.length > 1) {
    return {
      subject: t(`${bookings.length} Termine haben Kunden im Kalender abgesagt`, `Customers have cancelled ${bookings.length} appointments in their calendars`),
      title: t("Fallen diese Termine aus?", "Are these appointments cancelled?"),
      paragraph: t("diese Termine haben Kunden in ihrem eigenen Kalender abgesagt. Gebucht sind sie noch, und die Zeiten bleiben belegt.", "Customers have cancelled these appointments in their own calendars. They are still booked, and the times remain taken."),
      note,
    };
  }
  return {
    subject: t(`Vom Kunden im Kalender abgesagt: ${what(first, t)} am ${when}`, `Cancelled by the customer in their calendar: ${what(first, t)} on ${when}`),
    title: t("Fällt dieser Termin aus?", "Is this appointment cancelled?"),
    paragraph: t(`${customerOf(first)?.name ?? "Der Kunde"} hat den Termin „${first.eventType.title}“ im eigenen Kalender abgesagt. Gebucht ist er noch, und die Zeit bleibt belegt.`, `${customerOf(first)?.name ?? "The customer"} has cancelled the appointment “${first.eventType.title}” in their own calendar. It is still booked, and the time remains taken.`),
    note,
  };
}

function questionMail(bookings: Asked[], question: Ask): NewJob[] {
  const host = bookings[0]?.host;
  if (!host?.email) return [];
  const t = teamTexts(host.language);
  const { paragraph, ...content } = question(bookings, host, t);
  const mail = renderMail({
    lang: t.lang,
    ...content,
    greeting: hello(host, t),
    paragraphs: [paragraph],
    facts: bookings.map((b) => ({ label: formatDateTime(b.startTime, host.timeZone, t.locale), value: what(b, t) })),
    action: { label: t("Jetzt entscheiden", "Decide now"), href: `${appUrl()}/dashboard` },
  });
  return [{ kind: "mail", payload: { to: host.email, ...mail }, expiresAt: bookings.at(-1)!.startTime }];
}

const settled = () => new UserError("Dieser Termin wurde inzwischen geändert. Lade die Seite bitte neu.", "This appointment has been changed in the meantime. Please reload the page.");

/** Legt den Eintrag im Kalender noch einmal an. Kunde und Gäste erfahren, dass der Termin stattfindet. */
export async function putBack(booking: BookingDetails) {
  if (booking.startTime <= new Date()) throw new UserError("Dieser Termin hat schon begonnen.", "This appointment has already started.");
  const { calendarGoneAt, calendarGoneMailedAt, googleEventId, zoomMeetingId, meetingUrl } = booking;
  const started = await db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({
      where: { ...sharing(booking), status: "CONFIRMED", googleEventId, calendarGoneAt: { not: null } },
      data: { ...NOT_DECLINED, googleEventId: null, calendarGoneAt: null, calendarGoneMailedAt: null, calendarBusyUntil: booking.groupId ? calendarBusyUntil() : null },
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
    data: { ...NOT_DECLINED, googleEventId: null, calendarUid: null, calendarGoneAt: null, calendarGoneMailedAt: null },
  });
  if (!count) throw settled();
}

/** Der Termin findet statt, obwohl ihn der Kunde in seinem Kalender abgesagt hat. */
export async function keepDeclined({ id }: Pick<Booking, "id">) {
  const { count } = await db.booking.updateMany({
    where: { id, status: "CONFIRMED", calendarDeclinedAt: { not: null } },
    data: { ...NOT_DECLINED, calendarDeclineKept: true },
  });
  if (!count) throw settled();
}
