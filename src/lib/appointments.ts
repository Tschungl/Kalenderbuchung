import type { Prisma } from "@prisma/client";
import { ROW_DETAILS } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { takenByGroup } from "@/lib/group";

type RowBooking = Prisma.BookingGetPayload<{ include: typeof ROW_DETAILS }>;

/** Zeile einer Buchungsliste. `taken` steht nur an Gruppenterminen: Die Zeile gilt dann für alle Kunden zusammen. */
export type Appointment = RowBooking & { /** Belegte Plätze, 0 = abgesagt */ taken?: number };

/** So viele Buchungen je Zeile werden durchgesehen, bevor noch einmal nachgeladen wird */
const PER_ROW = 10;

/**
 * Termine für eine Liste. Zu einem Gruppentermin gibt es viele Buchungen, er steht aber nur einmal da. Absagen einzelner
 * Kunden zeigt erst seine eigene Seite.
 */
export async function appointments(where: Prisma.BookingWhereInput, { limit, direction = "asc" }: { limit: number; direction?: Prisma.SortOrder }): Promise<Appointment[]> {
  const orderBy = [{ startTime: direction }, { id: "asc" }] satisfies Prisma.BookingOrderByWithRelationInput[];
  const bookings = await db.booking.findMany({ where, include: ROW_DETAILS, orderBy, take: limit });
  if (!bookings.some((b) => b.groupId)) return bookings;
  for (let take = limit * PER_ROW; ; take *= 4) {
    const found = await db.booking.findMany({ where, select: { id: true, groupId: true, status: true }, orderBy, take });
    const taken = await takenByGroup([...new Set(found.flatMap((b) => b.groupId ?? []))]);
    const rows = new Map<string, string>();
    for (const { id, groupId, status } of found) {
      if (groupId && status !== "CONFIRMED" && taken.has(groupId)) continue;
      const key = groupId ?? id;
      if (!rows.has(key)) rows.set(key, id);
    }
    if (rows.size < limit && found.length === take) continue;
    const ids = [...rows.values()].slice(0, limit);
    const shown = new Map((await db.booking.findMany({ where: { id: { in: ids } }, include: ROW_DETAILS })).map((b) => [b.id, b]));
    return ids.flatMap((id) => shown.get(id) ?? []).map((b) => (b.groupId ? { ...b, taken: taken.get(b.groupId) ?? 0 } : b));
  }
}
