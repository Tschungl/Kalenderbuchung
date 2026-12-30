import { randomBytes } from "crypto";
import type { Prisma, Language } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { seatsText } from "@/lib/seats";
import { teamTexts } from "@/lib/texts/team";

/**
 * Gruppentermine: Meeting-Typen mit mehreren Plätzen, zum Beispiel für Kurse.
 *
 * Jeder Kunde hat eine eigene Buchung mit eigenem Link und eigenen Mails. Welche zusammengehören, sagt die `groupId`.
 * Zeit, Gastgeber, Kalendereintrag und Videolink sind bei allen gleich und stehen bei jeder Buchung. Im Kalendereintrag
 * stehen nur die Gastgeber, denn die Kunden sollen voneinander nichts erfahren.
 *
 * Wer etwas an einem Gruppentermin ändert, holt sich zuerst die Sperre seines Meeting-Typs (siehe src/lib/lock.ts).
 */

export const newGroupId = () => randomBytes(12).toString("hex");

/** So lange darf es dauern, den gemeinsamen Kalendereintrag anzulegen oder zu ändern. Danach gilt der Versuch als abgebrochen. */
const CALENDAR_BUSY_MS = 60_000;
export const calendarBusyUntil = () => new Date(Date.now() + CALENDAR_BUSY_MS);

/** Was alle Buchungen eines Gruppentermins gemeinsam haben */
export const SHARED = {
  groupId: true, hostId: true, coHostIds: true, startTime: true, endTime: true,
  googleEventId: true, calendarProvider: true, calendarAccountId: true, calendarId: true, calendarUid: true, calendarCheckedAt: true,
  meetingUrl: true, zoomMeetingId: true,
} satisfies Prisma.BookingSelect;

export type Session = { id: string; start: Date; hostId: string; taken: number; busyUntil: Date | null };

/** Feste Gruppentermine eines Meeting-Typs, die in diesem Zeitraum beginnen. Gelöschte im Kalender zählen nicht, bis der Gastgeber entschieden hat. */
export function sessionsBetween(eventTypeId: string, from: Date, to: Date, client: Prisma.TransactionClient = db) {
  return client.$queryRaw<Session[]>`
    SELECT b."groupId" AS "id", min(b."startTime") AS "start", min(b."hostId") AS "hostId", max(b."calendarBusyUntil") AS "busyUntil",
      count(a."id")::int AS "taken"
    FROM "Booking" b LEFT JOIN "Attendee" a ON a."bookingId" = b."id"
    WHERE b."eventTypeId" = ${eventTypeId} AND b."status" = 'CONFIRMED' AND b."groupId" IS NOT NULL AND b."calendarGoneAt" IS NULL
      AND b."startTime" >= ${from} AND b."startTime" < ${to}
    GROUP BY b."groupId"
    ORDER BY "start", "taken" DESC, "id"`;
}

/** Belegte Plätze des Gruppentermins, zu dem eine Buchung gehört. Sonst undefined. */
export async function takenIn(client: Prisma.TransactionClient, { groupId }: { groupId: string | null }) {
  return groupId ? client.attendee.count({ where: { booking: { groupId, status: "CONFIRMED" } } }) : undefined;
}

/** Belegte Plätze mehrerer Gruppentermine. Findet einer nicht mehr statt, fehlt er. Wer gelöscht ist, zählt weiter als eine Person. */
export async function takenByGroup(groupIds: string[]): Promise<Map<string, number>> {
  if (!groupIds.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; taken: number }[]>`
    SELECT "id", sum(greatest("people", 1))::int AS "taken" FROM (
      SELECT b."groupId" AS "id", count(a."id") AS "people"
      FROM "Booking" b LEFT JOIN "Attendee" a ON a."bookingId" = b."id"
      WHERE b."groupId" = ANY(${groupIds}) AND b."status" = 'CONFIRMED'
      GROUP BY b."id"
    ) AS bookings GROUP BY "id"`;
  return new Map(rows.map((r) => [r.id, r.taken]));
}

/** Zählt Termine. Ein Gruppentermin ist einer, egal wie viele kommen. */
export async function countAppointments(where: Prisma.BookingWhereInput, client: Prisma.TransactionClient = db) {
  const single = await client.booking.count({ where: { ...where, groupId: null } });
  const groups = await client.booking.groupBy({ by: ["groupId"], where: { ...where, groupId: { not: null } } });
  return single + groups.length;
}

/** So heißt ein Gruppentermin im Kalender des Gastgebers, z.B. „Yoga (3 von 10)“ */
export const groupTitle = ({ title, seats }: { title: string; seats: number }, taken: number, language: Language) => `${title} (${seatsText(seats, taken, teamTexts(language))})`;

/** Wie viele andere Kunden noch zum selben Termin kommen. Solange es welche gibt, findet er statt. */
export async function othersIn(client: Prisma.TransactionClient, { id, groupId }: { id: string; groupId: string | null }) {
  return groupId ? client.booking.count({ where: { groupId, status: "CONFIRMED", id: { not: id } } }) : 0;
}

/** Trifft alle Buchungen mit demselben Kalendereintrag: bei Gruppen alle zusammen, sonst nur diese eine */
export const sharing = ({ id, groupId }: { id: string; groupId: string | null }): Prisma.BookingWhereInput => (groupId ? { groupId } : { id });

/** Die älteste Buchung einer Gruppe steht für alle, wenn etwas nur einmal passieren soll */
export const OLDEST_FIRST = [{ createdAt: "asc" }, { id: "asc" }] satisfies Prisma.BookingOrderByWithRelationInput[];

/** Seite im Dashboard mit allen, die zu einem Gruppentermin kommen */
export const groupPath = (groupId: string) => `/dashboard/bookings/gruppe/${groupId}`;
export const groupUrl = (groupId: string) => appUrl() + groupPath(groupId);
