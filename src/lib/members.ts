import type { Prisma } from "@prisma/client";
import { CONNECTION, connectionOf } from "@/lib/calendarAccounts";
import { db } from "@/lib/db";

/** Alle Personen einer Organisation für Auswahllisten, mit Hinweis ob ihr Kalender verbunden ist */
export async function loadMembers(organizationId: string) {
  const users = await db.user.findMany({
    where: { memberships: { some: { organizationId } } },
    select: { id: true, name: true, email: true, timeZone: true, schedule: { select: { timeZone: true } }, ...CONNECTION },
    orderBy: { name: "asc" },
  });
  return users.map((u) => ({ id: u.id, name: u.name ?? u.email ?? "Ohne Namen", calendar: connectionOf(u).state === "ok", timeZone: u.schedule?.timeZone ?? u.timeZone }));
}

/** Änderungen an den Mitgliedern einer Organisation laufen nacheinander, damit immer mindestens ein Inhaber bleibt. */
export async function lockMembers(tx: Prisma.TransactionClient, organizationId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`mitglieder:${organizationId}`}, 0))`;
}

export const ownerCount = (tx: Prisma.TransactionClient, organizationId: string) => tx.membership.count({ where: { organizationId, role: "OWNER" } });
