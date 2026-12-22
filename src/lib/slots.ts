import { cache } from "react";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { computeSlots, type DateOverride, type HostAvailabilityInput, type Interval, type Slot, type WeeklyHours } from "@/lib/availability";
import { getBusy, pickProvider } from "@/lib/calendar";
import { getBusyCached } from "@/lib/busyCache";
import { extendWeekly, type NegotiationRules } from "@/lib/negotiation/rules";

const withHosts = {
  organization: true,
  hosts: { include: { user: { include: { schedule: true, accounts: { select: { provider: true } } } } } },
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

/** Eigene Buchungen aller Gastgeber in einer Abfrage; kollektive Termine blockieren jeden Gastgeber. */
async function bookingsByHost(hostIds: string[], from: Date, to: Date) {
  const bookings = await db.booking.findMany({
    where: {
      status: "CONFIRMED",
      startTime: { lt: to },
      endTime: { gt: from },
      OR: [{ hostId: { in: hostIds } }, { eventType: { mode: "COLLECTIVE", hosts: { some: { userId: { in: hostIds } } } } }],
    },
    select: { startTime: true, endTime: true, hostId: true, eventTypeId: true },
  });
  const collective = bookings.length
    ? await db.eventTypeHost.findMany({
        where: {
          userId: { in: hostIds },
          eventType: { mode: "COLLECTIVE" },
          eventTypeId: { in: [...new Set(bookings.map((b) => b.eventTypeId))] },
        },
        select: { eventTypeId: true, userId: true },
      })
    : [];
  const result = new Map<string, Interval[]>(hostIds.map((id) => [id, []]));
  for (const b of bookings) {
    const affected = new Set([b.hostId, ...collective.filter((c) => c.eventTypeId === b.eventTypeId).map((c) => c.userId)]);
    for (const id of affected) result.get(id)?.push({ start: b.startTime, end: b.endTime });
  }
  return result;
}

/**
 * Sammelt Arbeitszeiten + Belegt-Zeiten (Google/Outlook + eigene Buchungen) und berechnet Slots.
 *
 * Mit `rules` werden die erweiterten Verhandlungszeiten berücksichtigt
 * (längere Tage, ggf. Wochenende, kürzerer Vorlauf). `cached` erlaubt kurz
 * zwischengespeicherte Kalenderdaten und ist nur für die Anzeige gedacht.
 */
export async function getSlotsForEventType(
  et: LoadedEventType,
  from: Date,
  to: Date,
  opts: { rules?: NegotiationRules; cached?: boolean } = {},
): Promise<Slot[]> {
  const rules = opts.rules?.enabled ? opts.rules : undefined;
  const loadBusy = opts.cached ? getBusyCached : getBusy;
  const [ownBookings, calendars] = await Promise.all([
    bookingsByHost(et.hosts.map((h) => h.userId), from, to),
    Promise.all(
      et.hosts.map((h) =>
        loadBusy(h.userId, from, to, pickProvider(h.user.accounts)).catch((err) => {
          console.error(`[slots] Kalender-Abfrage für ${h.userId} fehlgeschlagen`, err);
          return null;
        }),
      ),
    ),
  ]);
  const hosts: HostAvailabilityInput[] = et.hosts.map((h, i) => {
    const schedule = h.user.schedule;
    const calendarBusy = calendars[i];
    const weekly = (schedule?.weekly ?? {}) as WeeklyHours;
    // Ist der Kalender nicht erreichbar, lieber keine Slots anbieten als Doppelbuchungen riskieren
    const unreachable = calendarBusy === null;
    return {
      id: h.userId,
      required: h.required,
      timeZone: schedule?.timeZone ?? h.user.timeZone,
      weekly: unreachable ? {} : rules ? extendWeekly(weekly, rules) : weekly,
      overrides: unreachable ? [] : ((schedule?.overrides ?? []) as DateOverride[]),
      busy: [...(calendarBusy ?? []), ...(ownBookings.get(h.userId) ?? [])],
    };
  });

  return computeSlots({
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

const DAY_MS = 86_400_000;
/** Größter Zeitraum, der auf einmal abgefragt wird */
export const MAX_RANGE_DAYS = 42;

export type StartTimes = { from: string; to: string; starts: number[] };

/** Freie Startzeiten in kompakter Form (Minuten seit 1970) für das Buchungs-Widget. */
export async function getStartTimes(et: LoadedEventType, from: Date, to: Date): Promise<StartTimes> {
  const slots = await getSlotsForEventType(et, from, to, { cached: true });
  return { from: from.toISOString(), to: to.toISOString(), starts: slots.map((s) => s.start.getTime() / 60_000) };
}

/** Erster Zeitraum einer Buchungsseite: ab heute (mit Rand für andere Zeitzonen) sechs Wochen. */
export function initialRange(now = Date.now()) {
  const from = Math.floor(now / DAY_MS) * DAY_MS - DAY_MS;
  return { from: new Date(from), to: new Date(from + MAX_RANGE_DAYS * DAY_MS) };
}

/** Startet die Abfrage beim Rendern, damit die Zeiten im selben Seitenaufruf mitkommen. null = Browser fragt selbst nach. */
export function initialStartTimes(et: LoadedEventType): Promise<StartTimes | null> {
  const { from, to } = initialRange();
  return getStartTimes(et, from, to).catch((err) => {
    console.error("[slots] Vorladen fehlgeschlagen", err);
    return null;
  });
}

/** Lädt Belegt-Zeiten vor, sobald jemand die Übersicht einer Organisation öffnet. */
export async function warmUpOrganization(organizationId: string) {
  const hosts = await db.user.findMany({
    where: { hostOf: { some: { eventType: { organizationId, active: true } } } },
    select: { id: true, accounts: { select: { provider: true } } },
    take: 20,
  });
  const { from, to } = initialRange();
  await Promise.allSettled(hosts.map((h) => getBusyCached(h.id, from, to, pickProvider(h.accounts))));
}
