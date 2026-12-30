import type { Prisma } from "@prisma/client";
import { earliestStart } from "@/lib/availability";
import { searchedPhone } from "@/lib/phone";
import { storable } from "@/lib/security/input";

type Param = string | string[] | undefined | null;

/** Angaben aus der Adresszeile können mehrfach vorkommen oder Zeichen enthalten, die die Datenbank ablehnt */
const text = (value: Param) => storable((Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim().slice(0, 100));

/** Seitengröße langer Listen im Dashboard. „Weitere anzeigen“ holt jeweils so viele dazu. */
export const PAGE = 50;
export const MAX_ROWS = 500;
export const readLimit = (value: Param) => Math.min(MAX_ROWS, Math.max(PAGE, Math.floor(Number(text(value))) || PAGE));
export const readSearch = text;

/**
 * Welche Buchungen eine Person sehen darf: alle der Organisation oder nur die, bei denen sie selbst
 * Gastgeber ist (siehe accessOf in src/lib/session.ts).
 */
export type Access = { organizationId: string; onlyHost?: string };

export const hostedBy = (userId: string): Prisma.BookingWhereInput => ({ OR: [{ hostId: userId }, { coHostIds: { has: userId } }] });

export const visibleBookings = ({ organizationId, onlyHost }: Access): Prisma.BookingWhereInput => ({
  organizationId,
  ...(onlyHost ? hostedBy(onlyHost) : {}),
});

/** Was eine Zeile in einer Buchungsliste zeigt */
export const ROW_DETAILS = {
  attendees: true,
  eventType: { select: { title: true, slug: true, mode: true, seats: true, locationType: true, locationValue: true } },
  host: { select: { name: true, email: true } },
  enteredBy: { select: { name: true, email: true } },
} satisfies Prisma.BookingInclude;

/** Auswahl über der Buchungsliste. „anfragen“ sind Termine, denen noch ein Gastgeber zustimmen muss. */
const VIEWS = ["kommend", "vergangen", "anfragen"] as const;
export type View = (typeof VIEWS)[number];

export type BookingFilterValues = { view: View; host: string; query: string };

/** Filter der Buchungsliste, gleich für Ansicht und Export */
export function readBookingFilter(params: { zeit?: Param; host?: Param; suche?: Param }): BookingFilterValues {
  return { view: VIEWS.find((v) => v === text(params.zeit)) ?? "kommend", host: text(params.host), query: text(params.suche) };
}

export const openRequests = (access: Access, now = new Date()): Prisma.BookingWhereInput => ({ ...visibleBookings(access), status: "PENDING", startTime: { gt: now } });

function inView(view: View, now: Date): Prisma.BookingWhereInput {
  if (view === "vergangen") return { endTime: { lt: now } };
  if (view === "anfragen") return { status: "PENDING", startTime: { gt: now } };
  return { startTime: { gte: earliestStart(now) }, endTime: { gte: now } };
}

export function bookingsWhere(access: Access, { view, host, query }: BookingFilterValues, now = new Date()): Prisma.BookingWhereInput {
  const number = searchedPhone(query);
  return {
    ...visibleBookings(access),
    ...inView(view, now),
    ...(host ? { AND: hostedBy(host) } : {}),
    ...(query
      ? {
          attendees: {
            some: { OR: [{ name: { contains: query, mode: "insensitive" } }, { email: { contains: query, mode: "insensitive" } }, { company: { contains: query, mode: "insensitive" } }, ...(number ? [{ phoneKey: { contains: number } }] : [])] },
          },
        }
      : {}),
  };
}
