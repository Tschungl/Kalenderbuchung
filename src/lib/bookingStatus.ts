import type { BookingStatus, ClosedBy } from "@prisma/client";

/** Diese Buchungen belegen ihre Zeit: feste Termine und Anfragen, die noch niemand beantwortet hat. */
export const OPEN_STATUS = ["PENDING", "CONFIRMED"] satisfies BookingStatus[];

/** Stand einer Buchung in einem Wort, für Dashboard und Export */
export function statusLabel({ status, closedBy, noShowAt }: { status: BookingStatus; closedBy: ClosedBy | null; noShowAt: Date | null }) {
  if (status === "DECLINED") return closedBy === "CUSTOMER" ? "zurückgezogen" : closedBy === "TIMEOUT" ? "verfallen" : "abgelehnt";
  if (status === "CONFIRMED" && noShowAt) return "nicht erschienen";
  return { PENDING: "angefragt", CONFIRMED: "gebucht", CANCELLED: "abgesagt" }[status];
}
