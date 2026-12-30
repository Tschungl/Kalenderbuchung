import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  MAX_BUFFER_MIN,
  MAX_DURATION_MIN,
  computeStarts,
  fullPeriods,
  type BusyInterval,
  type DateOverride,
  type HostAvailabilityInput,
  type Interval,
  type Slot,
  type WeeklyHours,
} from "@/lib/availability";
import { OPEN_STATUS } from "@/lib/bookingStatus";
import { getBusy } from "@/lib/calendar";
import { getBusyCached } from "@/lib/busyCache";
import { holidayOverrides } from "@/lib/holidays";
import { cutOut, type IgnoredEvent } from "@/lib/ignoredEvent";
import { extendWeekly, type NegotiationRules } from "@/lib/negotiation/rules";

const withHosts = {
  organization: true,
  // Feste Reihenfolge: Der erste Gastgeber legt bei gemeinsamen Terminen den Kalendereintrag an
  hosts: { orderBy: { id: "asc" }, include: { user: { include: { schedule: true } } } },
} satisfies Prisma.EventTypeInclude;

/** Pro Seitenaufruf nur eine Abfrage (Titel und Inhalt brauchen beide den Meeting-Typ) */
export const loadEventType = cache(async (orgSlug: string, eventSlug: string) =>
  db.eventType.findFirst({
    where: { slug: eventSlug, active: true, organization: { slug: orgSlug } },
    include: withHosts,
  }),
);

export async function loadEventTypeById(id: string) {
  return db.eventType.findFirst({ where: { id, active: true }, include: withHosts });
}

export type LoadedEventType = NonNullable<Awaited<ReturnType<typeof loadEventType>>>;
type Host = LoadedEventType["hosts"][number];

/** Jemand aus dem Team als Gastgeber eines Meeting-Typs, der dort nicht eingetragen ist */
export const standIn = (user: Host["user"], eventTypeId: string): Host => ({ id: `vertretung-${user.id}`, eventTypeId, userId: user.id, user, required: true, weight: 1, turn: 0 });

/**
 * Meeting-Typ eines Termins, der verschoben werden soll. Hat ihn jemand übernommen, der dort nicht eingetragen ist,
 * geht es um die freien Zeiten dieser Person. Sonst fiele der Termin beim Verschieben an den alten Gastgeber zurück.
 */
export async function loadEventTypeOf(booking: { eventTypeId: string; hostId: string }) {
  const et = await loadEventTypeById(booking.eventTypeId);
  if (!et || et.mode === "COLLECTIVE" || et.hosts.some((h) => h.userId === booking.hostId)) return et;
  const user = await db.user.findFirst({ where: { id: booking.hostId, memberships: { some: { organizationId: et.organizationId } } }, include: { schedule: true } });
  // Wer nicht mehr im Team ist, nimmt auch keine neuen Zeiten an
  if (!user) return et;
  const host = standIn(user, et.id);
  return { ...et, hosts: et.mode === "SINGLE" ? [host] : [...et.hosts, host] };
}

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
type BusyRow = { startTime: Date; endTime: Date; hostIds: string[]; bufferBeforeMin: number; bufferAfterMin: number };

/**
 * Termine und offene Anfragen der Gastgeber, die in den Zeitraum hineinreichen, mit Pufferzeiten.
 * Die untere Grenze beim Beginn hält die Abfrage schnell: ohne sie liefe sie durch alle vergangenen Termine.
 */
export async function bookingsByHost(
  hostIds: string[],
  from: Date,
  to: Date,
  { ignoreId, client = db }: { ignoreId?: string; client?: Prisma.TransactionClient } = {},
): Promise<Map<string, BusyInterval[]>> {
  const startsBefore = new Date(to.getTime() + MAX_BUFFER_MIN * MIN_MS);
  const endsAfter = new Date(from.getTime() - MAX_BUFFER_MIN * MIN_MS);
  const startsAfter = new Date(endsAfter.getTime() - MAX_DURATION_MIN * MIN_MS);
  const rows = await client.$queryRaw<BusyRow[]>`
    SELECT b."startTime", b."endTime", b."hostId" || b."coHostIds" AS "hostIds", e."bufferBeforeMin", e."bufferAfterMin"
    FROM "Booking" b JOIN "EventType" e ON e."id" = b."eventTypeId"
    WHERE b."status" IN ('PENDING', 'CONFIRMED')
      AND b."startTime" >= ${startsAfter} AND b."startTime" < ${startsBefore} AND b."endTime" > ${endsAfter}
      AND (b."hostId" = ANY(${hostIds}) OR b."coHostIds" && ${hostIds})
      AND b."id" <> ${ignoreId ?? ""}`;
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
  return host?.schedule?.timeZone ?? host?.timeZone ?? "Europe/Berlin";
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
  { ignoreId, client = db }: { ignoreId?: string; client?: Prisma.TransactionClient } = {},
): Promise<Map<string, Occupancy>> {
  const personal = new Map(et.hosts.map(({ userId, user }) => [userId, user.schedule]));
  const byDay = hostIds.some((id) => personal.get(id)?.maxPerDay);
  const reach = (days: number): [Date, Date] => [new Date(from.getTime() - days * DAY_MS), new Date(to.getTime() + days * DAY_MS)];
  const [weekFrom, weekTo] = reach(8);
  const [bookings, sameType] = await Promise.all([
    // Für das Tageslimit zählt der ganze Tag, nicht nur die Zeit um den Termin
    bookingsByHost(hostIds, ...(byDay ? reach(2) : ([from, to] as const)), { ignoreId, client }),
    et.maxPerDay || et.maxPerWeek
      ? client.booking.findMany({
          where: { eventTypeId: et.id, status: { in: OPEN_STATUS }, startTime: { gte: weekFrom, lt: weekTo }, id: { not: ignoreId } },
          select: { startTime: true },
        })
      : [],
  ]);
  const fullForAll = fullPeriods(sameType.map((b) => b.startTime.getTime()), et, eventTimeZone(et));
  return new Map(
    hostIds.map((id) => {
      const busy = bookings.get(id) ?? [];
      const schedule = personal.get(id);
      const own = schedule?.maxPerDay ? fullPeriods(busy.map((b) => b.start.getTime()), { maxPerDay: schedule.maxPerDay }, schedule.timeZone) : [];
      return [id, { busy, full: [...fullForAll, ...own] }];
    }),
  );
}

/** Arbeitszeiten einer Person samt Feiertagen und eigenen Ausnahmen */
export function workingHours({ schedule, timeZone }: Host["user"], from: Date, to: Date) {
  return {
    timeZone: schedule?.timeZone ?? timeZone,
    weekly: (schedule?.weekly ?? {}) as WeeklyHours,
    overrides: [...holidayOverrides(schedule?.holidays, from, to), ...((schedule?.overrides ?? []) as DateOverride[])],
  };
}

/** Eine Buchung, die gerade verschoben wird: ihre bisherige Zeit gilt als frei. */
export type MovedBooking = IgnoredEvent & { id: string; hostIds: string[] };

type SlotOptions = { rules?: NegotiationRules; cached?: boolean; moved?: MovedBooking };

/**
 * Sammelt Arbeitszeiten + Belegt-Zeiten (Google/Outlook + eigene Buchungen) und berechnet freie Startzeiten.
 *
 * Mit `rules` werden die erweiterten Verhandlungszeiten berücksichtigt
 * (längere Tage, ggf. Wochenende, kürzerer Vorlauf). `cached` erlaubt kurz
 * zwischengespeicherte Kalenderdaten und ist nur für die Anzeige gedacht.
 */
async function freeStarts(et: LoadedEventType, from: Date, to: Date, opts: SlotOptions) {
  const { moved, cached } = opts;
  const rules = opts.rules?.enabled ? opts.rules : undefined;
  // Pufferzeiten reichen über den Zeitraum hinaus
  const busyFrom = new Date(from.getTime() - et.bufferBeforeMin * MIN_MS);
  const busyTo = new Date(to.getTime() + et.bufferAfterMin * MIN_MS);
  const loadBusy = async (userId: string) => {
    const ignore = moved?.hostIds.includes(userId) ? moved : undefined;
    if (!cached) return getBusy(userId, busyFrom, busyTo, ignore);
    const busy = await getBusyCached(userId, from, to);
    return ignore ? cutOut(busy, ignore) : busy;
  };
  const [own, calendars] = await Promise.all([
    occupancy(et, et.hosts.map((h) => h.userId), from, to, { ignoreId: moved?.id }),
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
      weekly: unreachable ? {} : rules ? extendWeekly(weekly, rules) : weekly,
      overrides: unreachable ? [] : overrides,
      busy: [...(calendarBusy ?? []), ...own.get(h.userId)!.busy],
      full: own.get(h.userId)!.full,
    };
  });

  return computeStarts({
    hosts,
    mode: et.mode,
    durationMin: et.durationMin,
    bufferBeforeMin: et.bufferBeforeMin,
    bufferAfterMin: et.bufferAfterMin,
    minNoticeMin: rules ? Math.min(et.minNoticeMin, rules.minNoticeMin) : et.minNoticeMin,
    maxDaysAhead: et.maxDaysAhead,
    stepMin: et.slotStepMin,
    rangeStart: from,
    rangeEnd: to,
  });
}

export async function getSlotsForEventType(et: LoadedEventType, from: Date, to: Date, opts: SlotOptions = {}): Promise<Slot[]> {
  const starts = await freeStarts(et, from, to, opts);
  return starts.map(({ start, hostIds }) => ({ start: new Date(start), end: new Date(start + et.durationMin * MIN_MS), hostIds }));
}

/** Größter Zeitraum, der auf einmal abgefragt wird */
export const MAX_RANGE_DAYS = 42;

export type StartTimes = { from: string; to: string; starts: number[] };

/** Freie Startzeiten in kompakter Form (Minuten seit 1970) für das Buchungs-Widget. */
export async function getStartTimes(et: LoadedEventType, from: Date, to: Date, moved?: MovedBooking): Promise<StartTimes> {
  const free = await freeStarts(et, from, to, { cached: true, moved });
  // Auf die bisherige Zeit lässt sich nicht verschieben
  const starts = free.filter(({ start }) => start !== moved?.start.getTime());
  return { from: from.toISOString(), to: to.toISOString(), starts: starts.map(({ start }) => start / MIN_MS) };
}

/** Erster Zeitraum einer Buchungsseite: ab heute (mit Rand für andere Zeitzonen) sechs Wochen. */
export function initialRange(now = Date.now()) {
  const from = Math.floor(now / DAY_MS) * DAY_MS - DAY_MS;
  return { from: new Date(from), to: new Date(from + MAX_RANGE_DAYS * DAY_MS) };
}

/** Startet die Abfrage beim Rendern, damit die Zeiten im selben Seitenaufruf mitkommen. null = Browser fragt selbst nach. */
export function initialStartTimes(et: LoadedEventType, moved?: MovedBooking): Promise<StartTimes | null> {
  const { from, to } = initialRange();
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
