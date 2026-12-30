import type { Prisma } from "@prisma/client";
import { CustomerError } from "@/lib/texts/errors";

/** Zur Wahl unter „Einstellungen“, dazu „ohne Obergrenze“ (null) */
export const OPEN_LIMITS = [1, 2, 3, 5, 10, 20];

type Limited = { organizationId: string; organization: { maxOpenPerCustomer: number | null } };

/** Sperre, mit der gleichzeitige Buchungen derselben Adresse nacheinander zählen */
export const customerKey = (et: Limited, email: string) => `kunde ${et.organizationId} ${email}`;

/**
 * Höchstens so viele offene Termine bucht eine Adresse selbst, über alle Meeting-Typen der Organisation. Was das Team einträgt,
 * zählt nicht mit: Sonst könnte ein Stammkunde mit einer Serie nichts mehr buchen. Eine Anfrage, die einen festen Termin
 * verschieben soll, zählt auch nicht, denn der feste zählt schon.
 */
export async function checkOpenLimit(client: Prisma.TransactionClient, et: Limited, email: string) {
  const max = et.organization.maxOpenPerCustomer;
  if (!max) return;
  const open = await client.booking.count({
    where: {
      organizationId: et.organizationId,
      status: { in: ["CONFIRMED", "PENDING"] },
      startTime: { gt: new Date() },
      enteredById: null,
      attendees: { some: { email, isGuest: false } },
      NOT: { status: "PENDING", rescheduledFromId: { not: null } },
    },
  });
  if (open >= max) throw new CustomerError((tx) => tx.tooManyOpen(max), 403);
}
