import type { Prisma } from "@prisma/client";
import { earliestStart } from "@/lib/availability";

type Param = string | string[] | undefined | null;

/** Angaben aus der Adresszeile können mehrfach vorkommen oder Zeichen enthalten, die die Datenbank ablehnt */
const text = (value: Param) => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).replaceAll("\0", "").trim().slice(0, 100);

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

export type BookingFilterValues = { past: boolean; host: string; query: string };

/** Filter der Buchungsliste, gleich für Ansicht und Export */
export function readBookingFilter(params: { zeit?: Param; host?: Param; suche?: Param }): BookingFilterValues {
  return { past: text(params.zeit) === "vergangen", host: text(params.host), query: text(params.suche) };
}

export function bookingsWhere(access: Access, { past, host, query }: BookingFilterValues, now = new Date()): Prisma.BookingWhereInput {
  return {
    ...visibleBookings(access),
    ...(past ? { endTime: { lt: now } } : { startTime: { gte: earliestStart(now) }, endTime: { gte: now } }),
    ...(host ? { AND: hostedBy(host) } : {}),
    ...(query
      ? {
          attendees: {
            some: { OR: [{ name: { contains: query, mode: "insensitive" } }, { email: { contains: query, mode: "insensitive" } }] },
          },
        }
      : {}),
  };
}
