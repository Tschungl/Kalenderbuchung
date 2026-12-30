import { Prisma } from "@prisma/client";
import { ROW_DETAILS, visibleBookings, type Access } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { searchedPhone } from "@/lib/phone";

/**
 * Kundenverzeichnis. Eine eigene Tabelle gibt es nicht: Wer gebucht hat, steht an den Buchungen,
 * und die E-Mail-Adresse hält alle Termine einer Person zusammen. Wer keine hat, ist an Name und
 * Telefonnummer wiederzuerkennen. In der Adresszeile steht die Kennung eines ihrer Einträge (Attendee.id).
 */
export type Person = { id: string; name: string; email: string | null; phoneKey: string | null };

/** Alle Einträge einer Person. Fehlt auch die Nummer, ist nur der Eintrag selbst sicher: Zwei „Herr Müller“ sind selten derselbe. */
export const entriesOf = ({ id, name, email, phoneKey }: Person): Prisma.AttendeeWhereInput => (email ? { email } : phoneKey ? { email: null, phoneKey, name } : { id });

export type Customer = Omit<Person, "phoneKey"> & {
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
  // Zwei Bedingungen statt einer mit OR, damit die Datenbank für jede ihren Index nutzt
  const noNewer = (same: Prisma.Sql) => Prisma.sql`NOT EXISTS (
    SELECT 1 FROM "Attendee" a2 JOIN "Booking" b2 ON b2."id" = a2."bookingId"
    WHERE ${same} ${query ? Prisma.empty : Prisma.sql`AND NOT a2."isGuest"`} AND ${visible(newer)} AND (b2."createdAt", a2."id") > (b."createdAt", a."id")
  )`;
  return db.$queryRaw<Customer[]>`
    WITH people AS (
      SELECT a."id", a."name", a."email", a."phone", a."phoneKey", b."createdAt"
      FROM "Booking" b JOIN "Attendee" a ON a."bookingId" = b."id"
      WHERE ${visible(b)} AND ${query ? Prisma.sql`(a."name" ILIKE ${like} OR a."email" ILIKE ${like} ${number ? Prisma.sql`OR a."phoneKey" LIKE ${`%${number}%`}` : Prisma.empty})` : Prisma.sql`NOT a."isGuest"`}
        AND ${noNewer(Prisma.sql`a2."email" = a."email"`)}
        AND (a."email" IS NOT NULL OR a."phoneKey" IS NULL OR ${noNewer(Prisma.sql`a2."email" IS NULL AND a2."phoneKey" = a."phoneKey" AND a2."name" = a."name"`)})
      ORDER BY b."createdAt" DESC, a."id" DESC LIMIT ${limit}
    )
    SELECT people."id", people."name", people."email", people."phone", counts.* FROM people CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE b."status" = 'CONFIRMED')::int AS "bookings",
             max(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" < ${now}) AS "last",
             min(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" >= ${now}) AS "next"
      FROM "Booking" b WHERE ${visible(b)} AND b."id" IN (
        SELECT a."bookingId" FROM "Attendee" a WHERE a."email" = people."email"
        UNION SELECT a."bookingId" FROM "Attendee" a WHERE a."id" = people."id"
        UNION SELECT a."bookingId" FROM "Attendee" a WHERE people."email" IS NULL AND a."email" IS NULL AND a."phoneKey" = people."phoneKey" AND a."name" = people."name"
      )
    ) counts
    ORDER BY people."createdAt" DESC, people."id" DESC`;
}

/** So viele Termine zeigt die Seite einer Person */
const MAX_SHOWN = 200;

/** Eine Person mit ihren Terminen, die spätesten zuerst. `id` ist ein beliebiger ihrer Einträge. */
export async function findCustomer(access: Access, id: string) {
  const person = await db.attendee.findFirst({ where: { id, booking: visibleBookings(access) } });
  if (!person) return null;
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
  return { id, email, phone, phoneKey, name: own[0].name, timeZone: own[0].timeZone, language: newestFirst[0].language, bookings: bookings.slice(0, MAX_SHOWN), more: bookings.length > MAX_SHOWN };
}
