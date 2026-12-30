import type { BookingStatus, ClosedBy } from "@prisma/client";
import { both, type Both } from "@/lib/texts/team";

/** Diese Buchungen belegen ihre Zeit: feste Termine und Anfragen, die noch niemand beantwortet hat. */
export const OPEN_STATUS = ["PENDING", "CONFIRMED"] satisfies BookingStatus[];

/** Seite im Dashboard mit allem zu einer Buchung */
export const bookingPath = (id: string) => `/dashboard/bookings/${id}`;

/** Stand einer Buchung in einem Wort, für Dashboard und Export */
export function statusLabel({ status, closedBy, noShowAt }: { status: BookingStatus; closedBy: ClosedBy | null; noShowAt: Date | null }): Both {
  if (status === "DECLINED") return closedBy === "CUSTOMER" ? both("zurückgezogen", "withdrawn") : closedBy === "TIMEOUT" ? both("verfallen", "expired") : both("abgelehnt", "declined");
  if (status === "CONFIRMED" && noShowAt) return both("nicht erschienen", "no-show");
  return { PENDING: both("angefragt", "requested"), CONFIRMED: both("gebucht", "booked"), CANCELLED: both("abgesagt", "cancelled") }[status];
}
