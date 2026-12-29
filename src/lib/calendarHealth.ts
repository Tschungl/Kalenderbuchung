import type { Account } from "@prisma/client";
import { CalendarProblem, type ProblemKind } from "@/lib/calendarProblems";
import { db } from "@/lib/db";

type Key = Pick<Account, "provider" | "providerAccountId" | "problem">;

/**
 * Führt eine Abfrage aus und hält am Konto fest, ob sein Kalender noch lesbar ist. Ohne Kalender bietet die
 * Buchungsseite keine Zeiten an, und das fiele sonst niemandem auf, bis sich ein Kunde beschwert.
 * Dashboard und Mail weisen darauf hin (siehe calendarCheck.ts).
 */
export async function watch<T>(account: Key, work: () => Promise<T>): Promise<T> {
  try {
    const result = await work();
    await remember(account, null);
    return result;
  } catch (err) {
    if (err instanceof CalendarProblem) await remember(account, err.kind);
    throw err;
  }
}

/** Der Zugriff klappt nachweislich wieder */
export const problemSolved = (account: Key) => remember(account, null);

async function remember({ provider, providerAccountId, problem: known }: Key, problem: ProblemKind | null) {
  if (problem === known) return;
  try {
    await db.account.updateMany({ where: { provider, providerAccountId }, data: { problem, problemSince: problem ? new Date() : null } });
  } catch (err) {
    // Das Ergebnis der Abfrage zählt, auch wenn sich der Stand gerade nicht speichern lässt
    console.error("[kalender] Stand der Verbindung nicht gespeichert", err);
  }
}
