import { PrismaClient } from "@prisma/client";

/** Bei einem Ansturm wartet eine Buchung lieber etwas, als dass sie fehlschlägt. Von sich aus gäbe Prisma nach 2 Sekunden auf. */
const PATIENCE = { maxWait: 10_000, timeout: 15_000 };

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ?? connect();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

/** So oft beginnt eine Transaktion von vorn, wenn sie sich mit einer anderen gegenseitig blockiert hat */
const RETRIES = 3;

/**
 * Warten zwei Transaktionen aufeinander, bricht PostgreSQL eine davon ab, ohne dass etwas gespeichert ist. Ein zweiter
 * Versuch klappt dann. Deshalb darf in einer Transaktion nichts passieren, was sich nicht wiederholen lässt, etwa eine Mail.
 */
function connect() {
  const client = new PrismaClient({ transactionOptions: PATIENCE });
  const once = client.$transaction.bind(client) as (...args: unknown[]) => Promise<unknown>;
  const again = async (...args: unknown[]) => {
    for (let left = RETRIES; ; left--) {
      try {
        // Eine Liste von Abfragen ist nach dem ersten Versuch verbraucht
        return await once(...args);
      } catch (err) {
        if (!left || typeof args[0] !== "function" || !isDeadlock(err)) throw err;
        console.warn("[datenbank] Zwei Transaktionen haben sich blockiert, diese beginnt von vorn");
      }
    }
  };
  return Object.assign(client, { $transaction: again as typeof client.$transaction });
}

const isDeadlock = (err: unknown) => err instanceof Error && ((err as { code?: string }).code === "P2034" || err.message.includes("40P01"));
