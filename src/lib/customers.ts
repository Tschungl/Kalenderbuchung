import { Prisma } from "@prisma/client";
import { ROW_DETAILS, visibleBookings, type Access } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { searchedPhone } from "@/lib/phone";

/**
 * Kundenverzeichnis. Eine eigene Tabelle gibt es nicht: Wer gebucht hat, steht an den Buchungen,
 * und die E-Mail-Adresse hält alle Termine einer Person zusammen. Wer keine hat, ist an Name und
 * Telefonnummer wiederzuerkennen. In der Adresszeile steht die Kennung eines ihrer Einträge (Attendee.id).
 */
export type Person = { id: string; name: string; email: string | null; phoneKey: string | null; /** Mit dieser Serie ist die Person eingetragen */ seriesId: string | null };

/**
 * Alle Einträge einer Person. Fehlt auch die Nummer, ist nur der Eintrag selbst sicher, zwei „Herr Müller“ sind selten derselbe.
 * Eine Ausnahme sind Termine, die als Serie eingetragen wurden: Die gehören zusammen.
 */
export const entriesOf = ({ id, name, email, phoneKey, seriesId }: Person): Prisma.AttendeeWhereInput =>
  email ? { email } : phoneKey ? { email: null, phoneKey, name } : seriesId ? { email: null, phoneKey: null, name, booking: { seriesId } } : { id };

export type Customer = Omit<Person, "phoneKey" | "seriesId"> & {
  company: string | null;
  phone: string | null;
  /** Termine, die nicht abgesagt wurden */
  bookings: number;
  last: Date | null;
  next: Date | null;
};

/**
 * Kunden, die zuletzt gebucht haben, zuerst. Die Abfrage geht von den neuesten Buchungen rückwärts und
 * nimmt von jeder Person nur die letzte. So bleibt sie auch bei sehr vielen Buchungen bei wenigen Millisekunden.
 * Die Suche findet auch Personen, die nur als Gast eingeladen waren.
 */
export function listCustomers({ organizationId, onlyHost }: Access, query: string, limit: number, now = new Date()): Promise<Customer[]> {
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const number = searchedPhone(query);
  const visible = (b: Prisma.Sql) =>
    onlyHost
      ? Prisma.sql`${b}."organizationId" = ${organizationId} AND (${b}."hostId" = ${onlyHost} OR ${b}."coHostIds" @> ARRAY[${onlyHost}])`
      : Prisma.sql`${b}."organizationId" = ${organizationId}`;
  const [b, newer] = [Prisma.raw("b"), Prisma.raw("b2")];
  // Mehrere Bedingungen statt einer mit OR, damit die Datenbank für jede ihren Index nutzt
  const noNewer = (same: Prisma.Sql) => Prisma.sql`NOT EXISTS (
    SELECT 1 FROM "Attendee" a2 JOIN "Booking" b2 ON b2."id" = a2."bookingId"
    WHERE ${same} ${query ? Prisma.empty : Prisma.sql`AND NOT a2."isGuest"`} AND ${visible(newer)} AND (b2."createdAt", a2."id") > (b."createdAt", a."id")
  )`;
  return db.$queryRaw<Customer[]>`
    WITH people AS (
      SELECT a."id", a."name", a."email", a."company", a."phone", a."phoneKey", b."seriesId", b."createdAt"
      FROM "Booking" b JOIN "Attendee" a ON a."bookingId" = b."id"
      WHERE ${visible(b)} AND ${query ? Prisma.sql`(a."name" ILIKE ${like} OR a."email" ILIKE ${like} OR a."company" ILIKE ${like} ${number ? Prisma.sql`OR a."phoneKey" LIKE ${`%${number}%`}` : Prisma.empty})` : Prisma.sql`NOT a."isGuest"`}
        AND ${noNewer(Prisma.sql`a2."email" = a."email"`)}
        AND (a."email" IS NOT NULL OR a."phoneKey" IS NULL OR ${noNewer(Prisma.sql`a2."email" IS NULL AND a2."phoneKey" = a."phoneKey" AND a2."name" = a."name"`)})
        AND (a."email" IS NOT NULL OR a."phoneKey" IS NOT NULL OR b."seriesId" IS NULL OR ${noNewer(Prisma.sql`b2."seriesId" = b."seriesId" AND a2."email" IS NULL AND a2."phoneKey" IS NULL AND a2."name" = a."name"`)})
      ORDER BY b."createdAt" DESC, a."id" DESC LIMIT ${limit}
    )
    SELECT people."id", people."name", people."email", people."company", people."phone", counts.* FROM people CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE b."status" = 'CONFIRMED')::int AS "bookings",
             max(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" < ${now}) AS "last",
             min(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" >= ${now}) AS "next"
      FROM "Booking" b WHERE ${visible(b)} AND b."id" IN (
        SELECT a."bookingId" FROM "Attendee" a WHERE a."email" = people."email"
        UNION SELECT a."bookingId" FROM "Attendee" a WHERE a."id" = people."id"
        UNION SELECT a."bookingId" FROM "Attendee" a WHERE people."email" IS NULL AND a."email" IS NULL AND a."phoneKey" = people."phoneKey" AND a."name" = people."name"
        UNION SELECT a."bookingId" FROM "Attendee" a JOIN "Booking" s ON s."id" = a."bookingId"
          WHERE people."email" IS NULL AND people."phoneKey" IS NULL AND s."seriesId" = people."seriesId" AND a."email" IS NULL AND a."phoneKey" IS NULL AND a."name" = people."name"
      )
    ) counts
    ORDER BY people."createdAt" DESC, people."id" DESC`;
}

/** So viele Termine zeigt die Seite einer Person */
const MAX_SHOWN = 200;

/** Eine Person mit ihren Terminen, die spätesten zuerst. `id` ist ein beliebiger ihrer Einträge. */
export async function findCustomer(access: Access, id: string) {
  const found = await db.attendee.findFirst({ where: { id, booking: visibleBookings(access) }, include: { booking: { select: { seriesId: true } } } });
  if (!found) return null;
  const { booking: { seriesId }, ...entry } = found;
  const person = { ...entry, seriesId };
  const { email, phoneKey } = person;
  const bookings = await db.booking.findMany({
    where: { ...visibleBookings(access), attendees: { some: entriesOf(person) } },
    include: ROW_DETAILS,
    orderBy: { startTime: "desc" },
    take: MAX_SHOWN + 1,
  });
  // So hieß die Person bei ihrer jüngsten Buchung, und unter der zuletzt genannten Nummer ist sie zu erreichen
  const newestFirst = [...bookings].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const own = newestFirst.flatMap((b) => b.attendees.find((a) => a.id === id || (email ? a.email === email : a.phoneKey === phoneKey && a.name === person.name)) ?? []);
  const phone = own.find((a) => a.phone)?.phone ?? null;
  const company = own.find((a) => a.company)?.company ?? null;
  return { id, email, company, phone, phoneKey, seriesId, name: own[0].name, timeZone: own[0].timeZone, language: newestFirst[0].language, bookings: bookings.slice(0, MAX_SHOWN), more: bookings.length > MAX_SHOWN };
}
