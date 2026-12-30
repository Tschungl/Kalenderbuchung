import type { Prisma } from "@prisma/client";

/**
 * Sperrt Gastgeber und auf Wunsch einen Meeting-Typ bis zum Ende der Transaktion. Alles, was dieselbe Zeit oder denselben
 * Gruppentermin betrifft, läuft dadurch nacheinander. Die feste Reihenfolge verhindert, dass sich zwei gegenseitig blockieren.
 */
export async function lock(tx: Prisma.TransactionClient, eventTypeId: string | null, hostIds: string[] = []) {
  for (const id of [...(eventTypeId ? [eventTypeId] : []), ...[...hostIds].sort()]) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
  }
}
