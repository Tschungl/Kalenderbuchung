import { db } from "@/lib/db";

/**
 * Wer den Server betreibt, sieht im Dashboard unter „Betrieb“, ob alles läuft und welche Organisationen die App nutzen.
 * OPERATOR_EMAILS enthält E-Mail-Adressen mit Komma getrennt. Domains zählen nicht, sonst wäre es gleich die ganze Firma.
 */
export const operatorList = (env: Record<string, string | undefined> = process.env) =>
  (env.OPERATOR_EMAILS || "").toLowerCase().split(/[\s,;]+/).filter((entry) => /.@./.test(entry));

/** `emailVerified`: Seit wann bewiesen ist, dass die Adresse der Person gehört (siehe emailIsProven in src/lib/signup.ts) */
export const isOperator = ({ email, emailVerified }: { email?: string | null; emailVerified?: Date | null }) =>
  !!email && !!emailVerified && operatorList().includes(email.toLowerCase());

const DAY = 86_400_000;
/** So viele Organisationen stehen höchstens in der Liste */
export const MAX_LISTED = 200;

type Listed = { id: string; name: string; slug: string; createdAt: Date; members: number; recent: number; last: Date | null };

/** Zahlen über alle Organisationen, die eifrigsten zuerst. Bewusst ohne Namen oder Adressen von Kunden. */
export async function operatorOverview(now = new Date()) {
  const since = new Date(now.getTime() - 30 * DAY);
  const [organizations, [totals], brokenCalendars] = await Promise.all([
    db.$queryRaw<Listed[]>`
      SELECT o."id", o."name", o."slug", o."createdAt",
        (SELECT count(*)::int FROM "Membership" m WHERE m."organizationId" = o."id") AS "members",
        (SELECT count(*)::int FROM "Booking" b WHERE b."organizationId" = o."id" AND b."createdAt" >= ${since}) AS "recent",
        (SELECT max(b."createdAt") FROM "Booking" b WHERE b."organizationId" = o."id") AS "last"
      FROM "Organization" o
      ORDER BY "recent" DESC, o."createdAt" DESC, o."id"
      LIMIT ${MAX_LISTED}`,
    db.$queryRaw<{ organizations: number; people: number; recent: number; upcoming: number }[]>`
      SELECT (SELECT count(*)::int FROM "Organization") AS "organizations",
        (SELECT count(*)::int FROM "User") AS "people",
        (SELECT count(*)::int FROM "Booking" WHERE "createdAt" >= ${since}) AS "recent",
        (SELECT count(*)::int FROM "Booking" WHERE "status" = 'CONFIRMED' AND "startTime" > ${now}) AS "upcoming"`,
    db.account.count({ where: { problem: { not: null } } }),
  ]);
  return { organizations, totals, brokenCalendars };
}
