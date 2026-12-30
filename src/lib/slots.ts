import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  ALWAYS,
  MAX_BUFFER_MIN,
  MAX_DURATION_MIN,
  computeStarts,
  fullPeriods,
  type BusyInterval,
  type DateOverride,
  type HostAvailabilityInput,
  type Interval,
  type Slot,
  type Start,
  type WeeklyHours,
} from "@/lib/availability";
import { MAX_PERIOD_DAYS, durationsOf, minutesOf, periodOf, readHours, type OwnHours } from "@/lib/bookable";
import { OPEN_STATUS } from "@/lib/bookingStatus";
import { getBusy } from "@/lib/calendar";
import { getBusyCached } from "@/lib/busyCache";
import { firstDayToLoad } from "@/lib/calendarGrid";
import { sessionsBetween } from "@/lib/group";
import { holidayOverrides } from "@/lib/holidays";
import { knownAs, meantSlug } from "@/lib/addresses";
import { cutOut, type IgnoredEvent } from "@/lib/ignoredEvent";
import { extendWeekly, type NegotiationRules } from "@/lib/negotiation/rules";
import { isGroup, seatsLeft } from "@/lib/seats";

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;

const withHosts = {
  organization: true,
  // Feste Reihenfolge: Der erste Gastgeber legt bei gemeinsamen Terminen den Kalendereintrag an
  hosts: { orderBy: { id: "asc" }, include: { user: { include: { schedule: true } } } },
} satisfies Prisma.EventTypeInclude;

/**
 * Der Meeting-Typ hinter einem Link, auch unter einer früheren Adresse. Seine heutige steht im Ergebnis.
 * Pro Seitenaufruf nur eine Abfrage (Titel und Inhalt brauchen beide den Meeting-Typ).
 */
export const loadEventType = cache(async (orgSlug: string, eventSlug: string) => {
  const found = await db.eventType.findFirst({ where: { slug: eventSlug, active: true, organization: { slug: orgSlug } }, include: withHosts });
  if (found) return found;
  const [org, slug] = [meantSlug(orgSlug), meantSlug(eventSlug)];
  if (!org || !slug) return null;
  const known = await db.eventType.findMany({ where: { ...knownAs(slug), active: true, organization: knownAs(org) }, include: withHosts, orderBy: { createdAt: "desc" } });
  // Heißt inzwischen ein anderer so, ist der gemeint
  return known.find((et) => et.slug === slug) ?? known[0] ?? null;
});

/** `forTeam`: auch pausiert oder gelöscht, das betrifft nur neue Buchungen von Kunden */
export async function loadEventTypeById(id: string, { forTeam = false } = {}) {
  return db.eventType.findFirst({ where: { id, active: forTeam ? undefined : true }, include: withHosts });
}

/** Für das eigene Team, auch pausierte: Die sind nur für Kunden nicht buchbar. */
export const loadEventTypeForTeam = (organizationId: string, slug: string) =>
  db.eventType.findFirst({ where: { organizationId, slug, archivedAt: null }, include: withHosts });

export type LoadedEventType = NonNullable<Awaited<ReturnType<typeof loadEventType>>> & {
  /** Das Team trägt selbst ein: Pufferzeiten anderer Termine zählen nicht (siehe `atAnyTime`) */
  ignoreBuffers?: boolean;
  /** Nur Gruppentermine dieser Gastgeber kommen in Frage. Ohne Angabe alle, auch die von Vertretungen. */
  sessionsOf?: string[];
  /** Zeitzone des Meeting-Typs, wenn unter `hosts` nicht mehr alle seine Gastgeber stehen */
  timeZone?: string;
};
type Host = LoadedEventType["hosts"][number];

const STAND_IN = "vertretung-";

/** Jemand aus dem Team als Gastgeber eines Meeting-Typs, der dort nicht eingetragen ist */
export const standIn = (user: Host["user"], eventTypeId: string): Host => ({ id: `${STAND_IN}${user.id}`, eventTypeId, userId: user.id, user, required: true, weight: 1, turn: 0 });

/** Nur diese Gastgeber, ohne Angabe alle. Eigene Zeiten, Zeitraum und Limits des Meeting-Typs gelten weiter in seiner Zeitzone. */
export const onlyAt = (et: LoadedEventType, hostIds?: string[]): LoadedEventType =>
  hostIds ? { ...et, timeZone: eventTimeZone(et), hosts: et.hosts.filter((h) => hostIds.includes(h.userId)) } : et;

/** Kommt sonst reihum jemand dran, und hat jeder Kunde seinen eigenen Termin? Nur dann kann es auch eine bestimmte Person sein. */
export const takesTurns = (et: Pick<LoadedEventType, "mode" | "seats">) => et.mode === "ROUND_ROBIN" && !isGroup(et);

/** Suchen sich Kunden aus, bei wem der Termin ist? */
export const choosesHost = (et: Pick<LoadedEventType, "mode" | "seats" | "hostChoice" | "hosts">) => et.hostChoice && takesTurns(et) && et.hosts.length > 1;

/** Unter dieser Kennung steht ein Gastgeber auf Buchungsseiten zur Wahl. Die seines Kontos bleibt intern. */
export const hostKey = ({ id }: Pick<Host, "id">) => (id.startsWith(STAND_IN) ? "vertretung" : id);

type Appointment = { eventTypeId: string; hostId: string; hostWished: boolean; startTime: Date; endTime: Date };

/**
 * Meeting-Typ eines Termins, der verschoben werden soll. Der Termin behält dabei seine Länge. Hat sich der Kunde den
 * Gastgeber ausgesucht, geht es nur um dessen Zeiten. Eine andere Person wählen kann er selbst, das Team kann übergeben.
 */
export async function loadEventTypeOf(booking: Appointment, options?: { forTeam?: boolean }): Promise<LoadedEventType | null> {
  const et = await withPresentHost(booking, options);
  const bound = et && booking.hostWished && takesTurns(et) && (options?.forTeam || !choosesHost(et)) && et.hosts.some((h) => h.userId === booking.hostId);
  return bound ? onlyAt(et, [booking.hostId]) : et;
}

/** Hat jemand den Termin übernommen, der sonst nicht dazugehört, zählen auch seine freien Zeiten. Sonst fiele er an den alten Gastgeber zurück. */
async function withPresentHost(booking: Appointment, options?: { forTeam?: boolean }): Promise<LoadedEventType | null> {
  const usual = await loadEventTypeById(booking.eventTypeId, options);
  const et = usual && { ...usual, durationMin: Math.min(MAX_DURATION_MIN, Math.max(5, minutesOf(booking))), moreDurations: [] };
  if (!et || et.mode === "COLLECTIVE" || et.hosts.some((h) => h.userId === booking.hostId)) return et;
  const user = await db.user.findFirst({ where: { id: booking.hostId, memberships: { some: { organizationId: et.organizationId } } }, include: { schedule: true } });
  // Wer nicht mehr im Team ist, nimmt auch keine neuen Zeiten an
  if (!user) return et;
  const host = standIn(user, et.id);
  return { ...et, timeZone: eventTimeZone(et), hosts: et.mode === "SINGLE" ? [host] : [...et.hosts, host] };
}

/** Was nur für Kunden gilt, fällt weg, wenn das Team selbst einen Termin einträgt: Vorlauf, Limits und Buchungszeitraum. */
export const withoutCustomerRules = (et: LoadedEventType): LoadedEventType => ({
  ...et,
  showSeats: true,
  hostChoice: false,
  minNoticeMin: 0,
  maxDaysAhead: MAX_PERIOD_DAYS,
  bookableFrom: null,
  bookableUntil: null,
  maxPerDay: null,
  maxPerWeek: null,
  hosts: et.hosts.map((h) => ({ ...h, user: { ...h.user, schedule: h.user.schedule && { ...h.user.schedule, maxPerDay: null } } })),
});

const ANY_HOURS: OwnHours = { enabled: true, beyond: true, weekly: ALWAYS };

/** Zu jeder Uhrzeit, auch am Feiertag und direkt nach dem Termin davor. Nur was schon in den Kalendern steht, zählt weiter. */
export function atAnyTime(et: LoadedEventType): LoadedEventType {
  const free = withoutCustomerRules(et);
  return {
    ...free,
    ignoreBuffers: true,
    bufferBeforeMin: 0,
    bufferAfterMin: 0,
    slotStepMin: 5,
    hours: ANY_HOURS,
    hosts: free.hosts.map((h) => ({ ...h, user: { ...h.user, schedule: h.user.schedule && { ...h.user.schedule, overrides: [], holidays: null } } })),
  };
}

type BusyRow = { startTime: Date; endTime: Date; hostIds: string[]; bufferBeforeMin: number; bufferAfterMin: number };

type OccupancyOptions = {
  /** Diese Buchung zählt nicht mit */
  ignoreId?: string;
  /** Dieser Gruppentermin zählt nicht mit, mit allen seinen Buchungen */
  ignoreGroup?: string;
  client?: Prisma.TransactionClient;
};

/**
 * Termine und offene Anfragen der Gastgeber, die in den Zeitraum hineinreichen, mit Pufferzeiten. Ein Gruppentermin zählt
 * einmal. Die untere Grenze beim Beginn hält die Abfrage schnell: ohne sie liefe sie durch alle vergangenen Termine.
 */
export async function bookingsByHost(
  hostIds: string[],
  from: Date,
  to: Date,
  { ignoreId, ignoreGroup, client = db }: OccupancyOptions = {},
): Promise<Map<string, BusyInterval[]>> {
  const startsBefore = new Date(to.getTime() + MAX_BUFFER_MIN * MIN_MS);
  const endsAfter = new Date(from.getTime() - MAX_BUFFER_MIN * MIN_MS);
  const startsAfter = new Date(endsAfter.getTime() - MAX_DURATION_MIN * MIN_MS);
  const rows = await client.$queryRaw<BusyRow[]>`
    SELECT DISTINCT ON (coalesce(b."groupId", b."id"))
      b."startTime", b."endTime", b."hostId" || b."coHostIds" AS "hostIds", e."bufferBeforeMin", e."bufferAfterMin"
    FROM "Booking" b JOIN "EventType" e ON e."id" = b."eventTypeId"
    WHERE b."status" IN ('PENDING', 'CONFIRMED')
      AND b."startTime" >= ${startsAfter} AND b."startTime" < ${startsBefore} AND b."endTime" > ${endsAfter}
      AND (b."hostId" = ANY(${hostIds}) OR b."coHostIds" && ${hostIds})
      AND b."id" <> ${ignoreId ?? ""} AND b."groupId" IS DISTINCT FROM ${ignoreGroup ?? ""}`;
  const result = new Map<string, BusyInterval[]>(hostIds.map((id) => [id, []]));
  for (const r of rows) {
    const busy = { start: r.startTime, end: r.endTime, bufferBeforeMin: r.bufferBeforeMin, bufferAfterMin: r.bufferAfterMin };
    for (const id of r.hostIds) result.get(id)?.push(busy);
  }
  return result;
}

/** Zeitzone eines Meeting-Typs: die des ersten Gastgebers. In ihr zählen Tage und Wochen für Limits. */
export function eventTimeZone(et: LoadedEventType) {
  const host = et.hosts[0]?.user;
  return et.timeZone ?? host?.schedule?.timeZone ?? host?.timeZone ?? "Europe/Berlin";
}

type Occupancy = { busy: BusyInterval[]; full: Interval[] };

/**
 * Was bei jedem Gastgeber schon belegt ist: Termine, offene Anfragen und dazu die Tage und Wochen, an denen das
 * Limit des Meeting-Typs oder das eigene Tageslimit erreicht ist.
 */
export async function occupancy(
  et: LoadedEventType,
  hostIds: string[],
  from: Date,
  to: Date,
  { ignoreId, ignoreGroup, client = db }: OccupancyOptions = {},
): Promise<Map<string, Occupancy>> {
  const personal = new Map(et.hosts.map(({ userId, user }) => [userId, user.schedule]));
  const byDay = hostIds.some((id) => personal.get(id)?.maxPerDay);
  const reach = (days: number): [Date, Date] => [new Date(from.getTime() - days * DAY_MS), new Date(to.getTime() + days * DAY_MS)];
  const [weekFrom, weekTo] = reach(8);
  const [bookings, sameType] = await Promise.all([
    // Für das Tageslimit zählt der ganze Tag, nicht nur die Zeit um den Termin
    bookingsByHost(hostIds, ...(byDay ? reach(2) : ([from, to] as const)), { ignoreId, ignoreGroup, client }),
    et.maxPerDay || et.maxPerWeek
      ? client.booking.findMany({
          where: { eventTypeId: et.id, status: { in: OPEN_STATUS }, startTime: { gte: weekFrom, lt: weekTo }, id: { not: ignoreId } },
          select: { id: true, groupId: true, startTime: true },
        })
      : [],
  ]);
  // Ein Gruppentermin ist ein Termin, egal wie viele kommen
  const appointments = new Map(sameType.filter((b) => !ignoreGroup || b.groupId !== ignoreGroup).map((b) => [b.groupId ?? b.id, b.startTime.getTime()]));
  const fullForAll = fullPeriods([...appointments.values()], et, eventTimeZone(et));
  return new Map(
    hostIds.map((id) => {
      const booked = bookings.get(id) ?? [];
      const busy = et.ignoreBuffers ? booked.map(({ start, end }) => ({ start, end })) : booked;
      const schedule = personal.get(id);
      const own = schedule?.maxPerDay ? fullPeriods(busy.map((b) => b.start.getTime()), { maxPerDay: schedule.maxPerDay }, schedule.timeZone) : [];
      return [id, { busy, full: [...fullForAll, ...own] }];
    }),
  );
}

/** Arbeitszeiten einer Person samt Feiertagen und eigenen Ausnahmen */
export function workingHours({ schedule, timeZone }: Pick<Host["user"], "schedule" | "timeZone">, from: Date, to: Date) {
  return {
    timeZone: schedule?.timeZone ?? timeZone,
    weekly: (schedule?.weekly ?? {}) as WeeklyHours,
    overrides: [...holidayOverrides(schedule?.holidays, from, to), ...((schedule?.overrides ?? []) as DateOverride[])],
  };
}

/** Eine Buchung, die gerade verschoben wird: ihre bisherige Zeit gilt bei `hostIds` als frei. */
export type MovedBooking = IgnoredEvent & {
  id: string;
  hostIds: string[];
  /** So viele Personen brauchen danach einen Platz */
  people: number;
  /** Der ganze Gruppentermin zieht um, nicht nur diese Buchung */
  wholeGroup?: string;
};

type SlotOptions = { rules?: NegotiationRules; cached?: boolean; moved?: MovedBooking };
/** `longerMin` und `perHost` siehe SlotQuery. `block` ist der Zeitraum, für den Kalenderdaten zwischengespeichert werden. */
type StartOptions = SlotOptions & { longerMin?: number[]; perHost?: boolean; block?: Interval };

/**
 * Sammelt Arbeitszeiten + Belegt-Zeiten (Google/Outlook + eigene Buchungen) und berechnet freie Startzeiten.
 *
 * Mit `rules` werden die erweiterten Verhandlungszeiten berücksichtigt
 * (längere Tage, ggf. Wochenende, kürzerer Vorlauf). `cached` erlaubt kurz
 * zwischengespeicherte Kalenderdaten und ist nur für die Anzeige gedacht.
 */
async function freeStarts(et: LoadedEventType, wantedFrom: Date, wantedTo: Date, opts: StartOptions): Promise<Start[]> {
  const { moved, cached, block = { start: wantedFrom, end: wantedTo } } = opts;
  const rules = opts.rules?.enabled ? opts.rules : undefined;
  const typeZone = eventTimeZone(et);
  const period = periodOf(et, typeZone);
  const from = new Date(Math.max(wantedFrom.getTime(), period?.from ?? 0));
  const to = new Date(Math.min(wantedTo.getTime(), period?.until ?? Infinity));
  // Außerhalb eines festen Zeitraums muss kein Kalender gefragt werden
  if (from >= to) return [];
  const own = readHours(et.hours);
  const widen = (weekly: WeeklyHours) => (rules ? extendWeekly(weekly, rules) : weekly);
  // Pufferzeiten reichen über den Zeitraum hinaus
  const busyFrom = new Date(from.getTime() - et.bufferBeforeMin * MIN_MS);
  const busyTo = new Date(to.getTime() + et.bufferAfterMin * MIN_MS);
  const loadBusy = async (userId: string) => {
    const ignore = moved?.hostIds.includes(userId) ? moved : undefined;
    if (!cached) return getBusy(userId, busyFrom, busyTo, ignore);
    const busy = await getBusyCached(userId, block.start, block.end);
    return ignore ? cutOut(busy, ignore) : busy;
  };
  const [taken, calendars] = await Promise.all([
    occupancy(et, et.hosts.map((h) => h.userId), from, to, { ignoreId: moved?.id, ignoreGroup: moved?.wholeGroup }),
    Promise.all(
      et.hosts.map((h) =>
        loadBusy(h.userId).catch((err) => {
          console.error(`[slots] Kalender-Abfrage für ${h.userId} fehlgeschlagen`, err);
          return null;
        }),
      ),
    ),
  ]);
  const hosts: HostAvailabilityInput[] = et.hosts.map((h, i) => {
    const calendarBusy = calendars[i];
    const { timeZone, weekly, overrides } = workingHours(h.user, from, to);
    // Ist der Kalender nicht erreichbar, lieber keine Slots anbieten als Doppelbuchungen riskieren
    const unreachable = calendarBusy === null;
    return {
      id: h.userId,
      required: h.required,
      timeZone,
      weekly: unreachable ? {} : own.enabled && own.beyond ? ALWAYS : widen(weekly),
      overrides: unreachable ? [] : overrides,
      busy: [...(calendarBusy ?? []), ...taken.get(h.userId)!.busy],
      full: taken.get(h.userId)!.full,
    };
  });

  return computeStarts({
    hosts,
    mode: et.mode,
    durationMin: et.durationMin,
    longerMin: opts.longerMin,
    perHost: opts.perHost,
    hours: own.enabled ? { timeZone: typeZone, weekly: widen(own.weekly) } : undefined,
    bufferBeforeMin: et.bufferBeforeMin,
    bufferAfterMin: et.bufferAfterMin,
    minNoticeMin: rules ? Math.min(et.minNoticeMin, rules.minNoticeMin) : et.minNoticeMin,
    maxDaysAhead: period ? Infinity : et.maxDaysAhead,
    stepMin: et.slotStepMin,
    rangeStart: from,
    rangeEnd: to,
  });
}

export async function getSlotsForEventType(et: LoadedEventType, from: Date, to: Date, opts: SlotOptions = {}): Promise<Slot[]> {
  const starts = await freeStarts(et, from, to, opts);
  return starts.map(({ start, hostIds }) => ({ start: new Date(start), end: new Date(start + et.durationMin * MIN_MS), hostIds }));
}

/** Wann ein Termin beginnen muss, damit man jetzt noch dazukommen kann. Für Gruppentermine, die es schon gibt, zählt sonst nichts mehr. */
export function joinWindow(et: LoadedEventType) {
  const period = periodOf(et, eventTimeZone(et));
  const now = Date.now();
  return { earliest: Math.max(period?.from ?? 0, now + et.minNoticeMin * MIN_MS), latest: period?.until ?? now + et.maxDaysAhead * DAY_MS };
}

/** Gruppentermine, die es im Zeitraum schon gibt: Beginn und freie Plätze, auch wenn alle belegt sind */
async function openSessions(et: LoadedEventType, from: Date, to: Date): Promise<Map<number, number>> {
  const window = joinWindow(et);
  const earliest = Math.max(from.getTime(), window.earliest);
  const latest = Math.min(to.getTime(), window.latest);
  const sessions = new Map<number, number>();
  if (!isGroup(et) || earliest >= latest) return sessions;
  for (const { start, hostId, taken } of await sessionsBetween(et.id, new Date(earliest), new Date(latest))) {
    if (et.sessionsOf && !et.sessionsOf.includes(hostId)) continue;
    sessions.set(start.getTime(), Math.max(seatsLeft(et.seats, taken), sessions.get(start.getTime()) ?? 0));
  }
  return sessions;
}

/**
 * Darf zur selben Zeit noch eine zweite Gruppe beginnen? Nur wenn reihum jemand anderes sie hält. Sonst gäbe es einen
 * vollen Kurs doppelt, sobald ihn eine Vertretung übernommen hat und der Gastgeber dadurch wieder frei ist.
 */
export const mayRunTwice = (et: { mode: LoadedEventType["mode"] }) => et.mode === "ROUND_ROBIN";

type Offer = Start & { /** So viele Personen haben zu dieser Zeit noch Platz */ seats: number };

/** Freie Startzeiten, bei Gruppen auch die von Terminen, bei denen noch jemand dazukommen kann */
async function offers(et: LoadedEventType, from: Date, to: Date, opts: StartOptions): Promise<Offer[]> {
  const people = opts.moved?.people ?? 1;
  const [fresh, sessions] = await Promise.all([people > et.seats && isGroup(et) ? [] : freeStarts(et, from, to, opts), openSessions(et, from, to)]);
  // Für eine Zeit, zu der noch niemand kommt, sind alle Plätze frei
  const all = new Map(fresh.filter((s) => mayRunTwice(et) || !sessions.has(s.start)).map((s) => [s.start, { ...s, seats: et.seats }]));
  for (const [start, seats] of sessions) if (seats >= people && !all.has(start)) all.set(start, { start, hostIds: [], longer: 0, seats });
  return sessions.size ? [...all.values()].sort((a, b) => a.start - b.start) : [...all.values()];
}

/** Freie Zeiten mit Beginn und Ende im Zeitraum, bei Gruppen mit der Anzahl der freien Plätze */
export async function getOffers(et: LoadedEventType, from: Date, to: Date, opts: Pick<StartOptions, "cached" | "block"> = {}) {
  const length = et.durationMin * MIN_MS;
  const found = await offers(et, from, to, opts);
  return found.filter(({ start }) => start + length <= to.getTime()).map(({ start, seats }) => ({ start: new Date(start), end: new Date(start + length), seats }));
}

/** Größter Zeitraum, der auf einmal abgefragt wird */
export const MAX_RANGE_DAYS = 42;

export type StartTimes = {
  from: string;
  to: string;
  /** Beginn der kürzesten Termine */
  starts: number[];
  /** Nur bei wählbarer Länge: zu jeder Startzeit eine Ziffer, wie viele der längeren Termine dann auch noch passen */
  longer?: string;
  /** Nur bei Gruppen, wenn Kunden das sehen sollen: freie Plätze zu jeder Startzeit */
  seats?: number[];
  /**
   * Nur wenn Kunden sich die Person aussuchen: für jede (siehe `hostKey`) zu jeder Startzeit eine Ziffer, wie viele der
   * wählbaren Längen dann bei ihr passen. 0 = keine Zeit
   */
  hosts?: Record<string, string>;
};

/**
 * Freie Startzeiten in kompakter Form (Minuten seit 1970) für das Buchungs-Widget, für alle Längen auf einmal.
 * Dazu gehört alles, was im Zeitraum beginnt. Zählte das Ende, fehlte an jeder Grenze zwischen zwei Abfragen eine Zeit.
 */
export async function getStartTimes(et: LoadedEventType, from: Date, to: Date, moved?: MovedBooking): Promise<StartTimes> {
  const [durationMin, ...longerMin] = durationsOf(et);
  const latestEnd = new Date(to.getTime() + (longerMin.at(-1) ?? durationMin) * MIN_MS);
  const perHost = choosesHost(et);
  const free = await offers({ ...et, durationMin }, from, latestEnd, { cached: true, moved, longerMin, perHost, block: { start: from, end: to } });
  // Auf die bisherige Zeit lässt sich nicht verschieben
  const starts = free.filter(({ start }) => start < to.getTime() && start !== moved?.start.getTime());
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    starts: starts.map(({ start }) => start / MIN_MS),
    longer: longerMin.length ? starts.map(({ longer }) => longer).join("") : undefined,
    seats: isGroup(et) && et.showSeats ? starts.map(({ seats }) => seats) : undefined,
    hosts: perHost ? Object.fromEntries(et.hosts.map((h) => [hostKey(h), starts.map(({ fits }) => (fits!.has(h.userId) ? fits!.get(h.userId)! + 1 : 0)).join("")])) : undefined,
  };
}

/** Erster Zeitraum einer Buchungsseite: sechs Wochen ab heute oder ab dem ersten buchbaren Tag */
export function initialRange(firstBookable?: number) {
  const from = firstDayToLoad(Date.now(), firstBookable);
  return { from: new Date(from), to: new Date(from + MAX_RANGE_DAYS * DAY_MS) };
}

/** Startet die Abfrage beim Rendern, damit die Zeiten im selben Seitenaufruf mitkommen. null = Browser fragt selbst nach. */
export function initialStartTimes(et: LoadedEventType, moved?: MovedBooking): Promise<StartTimes | null> {
  const { from, to } = initialRange(periodOf(et, eventTimeZone(et))?.from);
  return getStartTimes(et, from, to, moved).catch((err) => {
    console.error("[slots] Vorladen fehlgeschlagen", err);
    return null;
  });
}

/** Lädt Belegt-Zeiten vor, sobald jemand die Übersicht einer Organisation öffnet. */
export async function warmUpOrganization(organizationId: string) {
  const hosts = await db.user.findMany({
    where: { hostOf: { some: { eventType: { organizationId, active: true } } } },
    select: { id: true },
    take: 20,
  });
  const { from, to } = initialRange();
  await Promise.allSettled(hosts.map((h) => getBusyCached(h.id, from, to)));
}
