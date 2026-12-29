import type { Prisma } from "@prisma/client";
import { earliestStart } from "@/lib/availability";

type Param = string | string[] | undefined | null;

/** Angaben aus der Adresszeile können mehrfach vorkommen oder Zeichen enthalten, die die Datenbank ablehnt */
const text = (value: Param) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).replaceAll("\0", "").trim().slice(0, 100);

export type BookingFilterValues = { past: boolean; host: string; query: string };

/** Filter der Buchungsliste, gleich für Ansicht und Export */
export function readBookingFilter(params: { zeit?: Param; host?: Param; suche?: Param }): BookingFilterValues {
  return { past: text(params.zeit) === "vergangen", host: text(params.host), query: text(params.suche) };
}

export function bookingsWhere(organizationId: string, { past, host, query }: BookingFilterValues, now = new Date()): Prisma.BookingWhereInput {
  return {
    organizationId,
    ...(past ? { endTime: { lt: now } } : { startTime: { gte: earliestStart(now) }, endTime: { gte: now } }),
    ...(host ? { OR: [{ hostId: host }, { coHostIds: { has: host } }] } : {}),
    ...(query
      ? {
          attendees: {
            some: { OR: [{ name: { contains: query, mode: "insensitive" } }, { email: { contains: query, mode: "insensitive" } }] },
          },
        }
      : {}),
  };
}
