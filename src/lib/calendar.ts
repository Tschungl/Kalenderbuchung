import type { Account, Booking } from "@prisma/client";
import { db } from "@/lib/db";
import type { Interval } from "@/lib/availability";
import { PRIMARY, byAge, countedCalendars, demoCalendar, isReadOnly, mayReadCalendar, mayWriteCalendar, providerOf, targetOf, type CalendarProvider, type Target } from "@/lib/calendarAccounts";
import { remember, watch } from "@/lib/calendarHealth";
import { CalendarProblem, inDoubt } from "@/lib/calendarProblems";
import {
  cancelGoogleEvent,
  createGoogleEvent,
  findGoogleEvent,
  getGoogleBusy,
  listGoogleCalendars,
  updateGoogleEvent,
  type CalendarInfo,
  type EventChange,
  type EventTime,
  type NewEvent,
} from "@/lib/google";
import type { IgnoredEvent } from "@/lib/ignoredEvent";
import { cancelMicrosoftEvent, createMicrosoftEvent, findLostMicrosoftEvent, findMicrosoftEvent, getMicrosoftBusy, listMicrosoftCalendars, updateMicrosoftEvent } from "@/lib/microsoft";

/**
 * Einheitliche Kalender-Schicht. Eine Person kann mehrere Konten verbinden, bei Google und bei Microsoft 365.
 * Belegt ist, was in einem der ausgewählten Kalender steht; neue Termine kommen in genau einen davon.
 */

/** Belegte Zeiten im Demo-Modus */
export function demoBusy(from: Date, to: Date): Interval[] {
  const busy: Interval[] = [];
  const day = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  for (; day < to; day.setUTCDate(day.getUTCDate() + 1)) {
    const d = day.getUTCDate();
    const at = (h: number, m = 0) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), d, h, m));
    // Mittagspause und je nach Tag ein bis zwei Termine (Zeiten in UTC, Berlin = +1 h im Winter)
    busy.push({ start: at(11), end: at(12) });
    if (d % 2 === 0) busy.push({ start: at(8), end: at(9, 30) });
    if (d % 3 === 0) busy.push({ start: at(13, 30), end: at(15) });
  }
  return busy.filter((b) => b.end > from && b.start < to);
}

type Setup = Target & { accounts: Account[] };

async function loadSetup(userId: string): Promise<Setup> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { targetAccountId: true, targetCalendarId: true, accounts: true } });
  return user ?? { targetAccountId: null, targetCalendarId: PRIMARY, accounts: [] };
}

/** Anbieter des Kalenders, in den neue Termine kommen. Danach richtet sich, ob Meet oder Teams von selbst dazukommt. */
export async function providerFor(userId: string): Promise<CalendarProvider> {
  const setup = await db.user.findUnique({
    where: { id: userId },
    select: { targetAccountId: true, targetCalendarId: true, accounts: { select: { provider: true, providerAccountId: true, createdAt: true, busyCalendars: true } } },
  });
  const target = setup && targetOf(setup, setup.accounts);
  return target ? providerOf(target.account) : "google";
}

/**
 * Fragt alle Kalender der Person frisch ab. `ignore` = Termin, der gerade verschoben wird und deshalb nicht zählt.
 * Ist auch nur einer nicht lesbar, schlägt die Abfrage fehl: lieber keine Zeiten anbieten als doppelt buchen.
 */
export async function getBusy(userId: string, from: Date, to: Date, ignore?: IgnoredEvent): Promise<Interval[]> {
  if (demoCalendar()) return demoBusy(from, to);
  const setup = await loadSetup(userId);
  const counted = countedCalendars(setup, setup.accounts);
  if (!counted.length) throw new Error(`Kein Kalender für User ${userId} verbunden`);
  const into = targetOf(setup, setup.accounts);
  // Hier würde jede Buchung beim Eintragen scheitern, also gibt es auch keine freien Zeiten
  if (into && isReadOnly(into.account)) {
    await remember(into.account, "write");
    throw new CalendarProblem("write", `In den Kalender von User ${userId} lässt sich nichts eintragen`);
  }
  const busy = await Promise.all(
    counted.map(({ account, calendarIds }) =>
      watch(account, () => (providerOf(account) === "microsoft" ? getMicrosoftBusy : getGoogleBusy)(account, calendarIds, from, to, ignore)),
    ),
  );
  return busy.flat();
}

/** Der Kalender hat nicht geantwortet. Vielleicht steht der Eintrag trotzdem dort, mit Einladungen an alle Beteiligten. */
export class LostEntry extends Error {
  constructor(readonly place: EventPlace, cause: unknown) {
    super("Keine Antwort vom Kalender", { cause });
  }
}

/** Trägt einen Termin in den Kalender ein, den die Person für neue Termine ausgewählt hat. */
export async function createCalendarEvent(userId: string, event: NewEvent) {
  if (demoCalendar()) {
    const code = event.requestId.replace(/[^a-z]/g, "").slice(0, 10).padEnd(10, "x");
    const meetUrl = event.withMeet ? `https://meet.google.com/${code.slice(0, 3)}-${code.slice(3, 7)}-${code.slice(7, 10)}` : null;
    return { eventId: `demo-${event.requestId}`, uid: null, meetUrl, provider: "google" as const, accountId: null, calendarId: PRIMARY };
  }
  const setup = await loadSetup(userId);
  const target = targetOf(setup, setup.accounts);
  if (!target) throw new Error(`Kein Kalender für User ${userId} verbunden`);
  const { account, calendarId } = target;
  const provider = providerOf(account);
  try {
    const created = await (provider === "microsoft" ? createMicrosoftEvent : createGoogleEvent)(account, calendarId, event);
    return { ...created, provider, accountId: account.providerAccountId, calendarId };
  } catch (err) {
    // Beim Lesen fiele das nicht auf: Die Seite würde weiter Zeiten zeigen, und jeder Kunde bekäme dieselbe Fehlermeldung
    if (err instanceof CalendarProblem) await remember(account, err.kind);
    if (!inDoubt(err)) throw err;
    throw new LostEntry(placeIn(userId, target, event), err);
  }
}

/** Dort steht ein neuer Eintrag, falls es ihn gibt. Bei Google ist unsere Kennung auch die des Eintrags, bei Microsoft muss man danach suchen. */
function placeIn(userId: string, { account, calendarId }: NonNullable<ReturnType<typeof targetOf>>, { requestId, start, end }: Pick<NewEvent, "requestId" | "start" | "end">): EventPlace {
  const provider = providerOf(account);
  const lost = provider === "microsoft" ? { from: start.toISOString(), to: end.toISOString() } : undefined;
  return { provider, accountId: account.providerAccountId, calendarId, userId, eventId: requestId, lost };
}

/** Wo der Eintrag eines abgebrochenen Vorgangs stehen könnte. null = Die Person hat keinen Kalender mehr */
export async function possiblePlace(userId: string, event: Pick<NewEvent, "requestId" | "start" | "end">): Promise<EventPlace | null> {
  if (demoCalendar()) return null;
  const setup = await loadSetup(userId);
  const target = targetOf(setup, setup.accounts);
  return target ? placeIn(userId, target, event) : null;
}

/** Wo ein Termin steht. Ohne Konto (Altbestand) ist es das zuerst verbundene des Anbieters. */
export type EventPlace = {
  userId: string;
  eventId: string;
  provider: string;
  accountId?: string | null;
  calendarId?: string;
  /** `eventId` ist nur unsere eigene Kennung. In diesem Zeitraum steht der Eintrag, falls es ihn gibt. */
  lost?: { from: string; to: string };
  /** Beim Löschen verschickt Google keine Absagen, siehe NewEvent */
  quiet?: boolean;
};

/** Wo der Eintrag einer Buchung steht. null = sie hat keinen */
export const placeOf = (b: Pick<Booking, "hostId" | "googleEventId" | "calendarProvider" | "calendarAccountId" | "calendarId">): EventPlace | null =>
  b.googleEventId ? { userId: b.hostId, eventId: b.googleEventId, provider: b.calendarProvider, accountId: b.calendarAccountId, calendarId: b.calendarId } : null;

async function accountWith({ userId, provider, accountId }: EventPlace) {
  const accounts = byAge(await db.account.findMany({ where: { userId } })).filter((a) => providerOf(a) === provider);
  return accountId ? accounts.find((a) => a.providerAccountId === accountId) : accounts[0];
}

export async function cancelCalendarEvent(place: EventPlace) {
  const { eventId, provider, calendarId = PRIMARY, lost, quiet = false } = place;
  if (demoCalendar() || eventId.startsWith("demo-")) return;
  const account = await accountWith(place);
  if (!account) throw new Error("Das Konto mit diesem Kalender ist nicht mehr verbunden. Bitte den Termin dort von Hand löschen.");
  if (provider !== "microsoft") return cancelGoogleEvent(account, calendarId, eventId, quiet);
  const id = lost ? await findLostMicrosoftEvent(account, calendarId, eventId, new Date(lost.from), new Date(lost.to)) : eventId;
  if (id) await cancelMicrosoftEvent(account, calendarId, id);
}

/** Ändert Titel oder Zeit eines Eintrags. false = Er wurde im Kalender gelöscht. */
export async function updateCalendarEvent(place: EventPlace, change: EventChange): Promise<boolean> {
  const { eventId, provider, calendarId = PRIMARY } = place;
  if (demoCalendar() || eventId.startsWith("demo-")) return true;
  const account = await accountWith(place);
  if (!account) throw new CalendarProblem("access", "Das Konto mit diesem Kalender ist nicht mehr verbunden");
  return (provider === "microsoft" ? updateMicrosoftEvent : updateGoogleEvent)(account, calendarId, eventId, change);
}

/** Sieht nach, wann ein Termin im Kalender steht. `null`: Er wurde dort gelöscht. */
export async function findCalendarEvent(place: EventPlace): Promise<EventTime | null> {
  const { eventId, provider, calendarId = PRIMARY } = place;
  const account = await accountWith(place);
  if (!account) throw new CalendarProblem("access", "Das Konto mit diesem Kalender ist nicht mehr verbunden");
  return (provider === "microsoft" ? findMicrosoftEvent : findGoogleEvent)(account, calendarId, eventId);
}

export type AccountCalendars = {
  id: string;
  provider: CalendarProvider;
  email: string | null;
  /** Ausgewählte Kalender, deren Termine als belegt zählen */
  busy: string[];
  problem: string | null;
  /** `null`: Die Liste lässt sich gerade nicht laden */
  calendars: CalendarInfo[] | null;
};

/** Alle Konten einer Person mit ihren Kalendern, direkt von Google und Outlook */
export async function calendarOverview(userId: string): Promise<{ accounts: AccountCalendars[]; target: { accountId: string; calendarId: string } | null }> {
  const setup = await loadSetup(userId);
  const target = targetOf(setup, setup.accounts);
  const counted = new Map(countedCalendars(setup, setup.accounts).map((c) => [c.account, c.calendarIds]));
  const accounts = await Promise.all(
    byAge(setup.accounts).map(async (account): Promise<AccountCalendars> => {
      const base = { id: account.providerAccountId, provider: providerOf(account), busy: account.busyCalendars, problem: account.problem };
      if (!mayReadCalendar(account)) return { ...base, email: account.email, calendars: null, problem: "access" };
      try {
        const { email, calendars: listed } = await (base.provider === "microsoft" ? listMicrosoftCalendars : listGoogleCalendars)(account);
        const calendars = mayWriteCalendar(account) ? listed : listed.map((c) => ({ ...c, writable: false }));
        // Die Liste ist da, also klappt der Zugriff wieder. Fehlen kann nur noch ein ausgewählter Kalender oder das Recht, dort etwas einzutragen.
        const gone = counted.get(account)?.some((id) => !calendars.some((c) => c.id === id));
        const locked = target?.account === account && !calendars.some((c) => c.id === target.calendarId && c.writable);
        if (!gone) await remember(account, locked ? "write" : null);
        return { ...base, email: account.email ?? email, calendars, problem: gone ? "calendar" : locked ? "write" : null };
      } catch (err) {
        console.error(`[kalender] Liste für ${userId} nicht geladen`, err);
        return { ...base, email: account.email, calendars: null, problem: err instanceof CalendarProblem ? err.kind : base.problem };
      }
    }),
  );
  return { accounts, target: target && { accountId: target.account.providerAccountId, calendarId: target.calendarId } };
}
