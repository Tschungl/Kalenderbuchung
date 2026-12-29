import { Prisma } from "@prisma/client";
import { visibleBookings, type Access } from "@/lib/bookingFilter";
import { db } from "@/lib/db";

/**
 * Kundenverzeichnis. Eine eigene Tabelle gibt es nicht: Wer gebucht hat, steht an den Buchungen,
 * und die E-Mail-Adresse hält alle Termine einer Person zusammen. In der Adresszeile steht statt
 * der E-Mail die Kennung eines ihrer Einträge (Attendee.id).
 */
export type Customer = {
  id: string;
  name: string;
  email: string;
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
  const visible = (b: Prisma.Sql) =>
    onlyHost
      ? Prisma.sql`${b}."organizationId" = ${organizationId} AND (${b}."hostId" = ${onlyHost} OR ${b}."coHostIds" @> ARRAY[${onlyHost}])`
      : Prisma.sql`${b}."organizationId" = ${organizationId}`;
  const [b, newer] = [Prisma.raw("b"), Prisma.raw("b2")];
  return db.$queryRaw<Customer[]>`
    WITH people AS (
      SELECT a."id", a."name", a."email", b."createdAt"
      FROM "Booking" b JOIN "Attendee" a ON a."bookingId" = b."id"
      WHERE ${visible(b)} AND ${query ? Prisma.sql`(a."name" ILIKE ${like} OR a."email" ILIKE ${like})` : Prisma.sql`NOT a."isGuest"`}
        AND NOT EXISTS (
          SELECT 1 FROM "Attendee" a2 JOIN "Booking" b2 ON b2."id" = a2."bookingId"
          WHERE a2."email" = a."email" ${query ? Prisma.empty : Prisma.sql`AND NOT a2."isGuest"`} AND ${visible(newer)}
            AND (b2."createdAt", a2."id") > (b."createdAt", a."id")
        )
      ORDER BY b."createdAt" DESC, a."id" DESC LIMIT ${limit}
    )
    SELECT people."id", people."name", people."email", counts.* FROM people CROSS JOIN LATERAL (
      SELECT count(*) FILTER (WHERE b."status" = 'CONFIRMED')::int AS "bookings",
             max(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" < ${now}) AS "last",
             min(b."startTime") FILTER (WHERE b."status" = 'CONFIRMED' AND b."endTime" >= ${now}) AS "next"
      FROM "Attendee" a JOIN "Booking" b ON b."id" = a."bookingId"
      WHERE a."email" = people."email" AND ${visible(b)}
    ) counts
    ORDER BY people."createdAt" DESC, people."id" DESC`;
}

/** So viele Termine zeigt die Seite einer Person */
const MAX_SHOWN = 200;

/** Eine Person mit ihren Terminen, die spätesten zuerst. `id` ist ein beliebiger ihrer Einträge. */
export async function findCustomer(access: Access, id: string) {
  const person = await db.attendee.findFirst({ where: { id, booking: visibleBookings(access) }, select: { email: true } });
  if (!person) return null;
  const { email } = person;
  const bookings = await db.booking.findMany({
    where: { ...visibleBookings(access), attendees: { some: { email } } },
    include: { attendees: true, eventType: { select: { title: true } }, host: { select: { name: true, email: true } } },
    orderBy: { startTime: "desc" },
    take: MAX_SHOWN + 1,
  });
  // So hieß die Person bei ihrer jüngsten Buchung
  const newest = bookings.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
  const { name } = newest.attendees.find((a) => a.email === email)!;
  return { id, email, name, bookings: bookings.slice(0, MAX_SHOWN), more: bookings.length > MAX_SHOWN };
}
