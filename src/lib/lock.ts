import type { Prisma } from "@prisma/client";

/**
 * Sperrt Gastgeber und auf Wunsch einen Meeting-Typ und einen Kunden bis zum Ende der Transaktion. Alles, was dieselbe Zeit oder denselben
 * Gruppentermin betrifft, läuft dadurch nacheinander. Die feste Reihenfolge verhindert, dass sich zwei gegenseitig blockieren.
 */
export async function lock(tx: Prisma.TransactionClient, eventTypeId: string | null, hostIds: string[] = [], customer?: string | null) {
  for (const id of [...(eventTypeId ? [eventTypeId] : []), ...[...hostIds].sort(), ...(customer ? [customer] : [])]) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
  }
}
