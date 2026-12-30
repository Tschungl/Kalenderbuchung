import { Prisma, type Negotiation } from "@prisma/client";
import { OPEN_STATUS } from "@/lib/bookingStatus";
import { entriesOf, type Person } from "@/lib/customers";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { readAnswers, type Participant } from "@/lib/intake";

/**
 * Kundendaten löschen, auf Wunsch einer Person oder nach der Aufbewahrungsfrist. Weg sind danach Name, Adresse,
 * Nachrichten und Antworten. Zeit, Meeting-Typ und Gastgeber bleiben, sie werden für die Statistik gebraucht.
 */

const BATCH = 1000;
const DAY = 86_400_000;
const REMOVED = "[…]";

/** Löscht die Kundendaten der ausgewählten Buchungen (Abfrage nach "id"). Liefert die Anzahl. */
const wipeBookings = (client: Prisma.TransactionClient, ids: Prisma.Sql) =>
  client.$executeRaw`
    WITH chosen AS (${ids}), people AS (DELETE FROM "Attendee" a USING chosen WHERE a."bookingId" = chosen."id")
    UPDATE "Booking" b SET "anonymizedAt" = now() AT TIME ZONE 'UTC', "notes" = NULL, "intakeAnswers" = NULL, "cancelReason" = NULL, "requestKey" = NULL
    FROM chosen WHERE b."id" = chosen."id"`;

/** Löscht den Inhalt der ausgewählten Gespräche mit dem Assistenten */
const wipeNegotiations = (client: Prisma.TransactionClient, ids: Prisma.Sql) =>
  client.$executeRaw`
    UPDATE "Negotiation" SET "anonymizedAt" = now() AT TIME ZONE 'UTC', "customerName" = '', "customerEmail" = '', "customerCompany" = NULL, "pendingReason" = NULL,
      "apiMessages" = '[]', "transcript" = '[]', "knownSlots" = '[]', "intakeAnswers" = '[]', "participants" = '[]',
      "status" = CASE WHEN "status" = 'BOOKED' THEN "status" ELSE 'CLOSED' END, "approvalToken" = NULL
    WHERE "id" IN (${ids})`;

const LETTER = "[\\p{L}\\p{M}\\d'’.-]";

/**
 * Entfernt eine Adresse aus allen Texten eines Werts, mit dem Namen davor, wenn sie als „Name <adresse>“ dasteht.
 * Wo der Name anfängt, ist nicht zu erkennen, darum fällt eher ein Wort zu viel weg als eines zu wenig.
 */
export function withoutAddress<T>(value: T, email: string): T {
  const name = `(?<!${LETTER})${LETTER}+(?: ${LETTER}+){0,3} ?<`;
  // Längere Adressen, in denen diese vorkommt, gehören jemand anderem
  const exact = `(?<![\\p{L}\\d._%+-])${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d-]|\\.[\\p{L}\\d])`;
  const address = new RegExp(`(?:${name})?${exact}>?`, "giu");
  const clean = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(address, REMOVED);
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([key, inner]) => [key, clean(inner)]));
    return v;
  };
  return clean(value) as T;
}

type StoredMessage = { content: unknown };

/**
 * Die Gedanken des Assistenten sind verschlüsselt. Ob eine Person darin vorkommt, lässt sich nicht nachsehen,
 * deshalb fallen sie weg. Zu einem geänderten Gespräch passen sie ohnehin nicht mehr.
 */
const withoutThoughts = (messages: StoredMessage[]) =>
  messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.filter((block) => !/thinking$/.test(block.type)) } : m));

/**
 * Löscht alles, was in dieser Organisation über eine Person gespeichert ist. Steht noch ein Termin mit ihr an,
 * geht das nicht: Ohne Namen und Adresse könnte ihn niemand mehr absagen.
 */
export async function eraseCustomer(organizationId: string, person: Person) {
  const { email } = person;
  const entries = entriesOf(person);
  await db.$transaction(async (tx) => {
    const upcoming = await tx.booking.count({
      where: { organizationId, status: { in: OPEN_STATUS }, endTime: { gt: new Date() }, attendees: { some: entries } },
    });
    if (upcoming) {
      throw new UserError(`${upcoming === 1 ? "Ein Termin mit dieser Person steht" : `${upcoming} Termine mit dieser Person stehen`} noch an. Sag ${upcoming === 1 ? "ihn" : "sie"} zuerst ab, dann lassen sich die Daten löschen.`, `${upcoming === 1 ? "One appointment with this person is" : `${upcoming} appointments with this person are`} still to come. Cancel ${upcoming === 1 ? "it" : "them"} first, then the data can be deleted.`);
    }
    const own = (await tx.booking.findMany({ where: { organizationId, attendees: { some: { ...entries, isGuest: false } } }, select: { id: true } })).map((b) => b.id);
    await wipeBookings(tx, Prisma.sql`SELECT unnest(${own}::text[]) AS "id"`);
    // Mails und Webhooks, die nicht ankamen, liegen sonst noch einen Monat bereit
    await tx.$executeRaw`DELETE FROM "Job" WHERE "organizationId" = ${organizationId} AND "failedAt" IS NOT NULL
      AND EXISTS (SELECT 1 FROM unnest(${email ? [...own, email] : own}::text[]) AS trace WHERE strpos("payload"::text, trace) > 0)`;
    // Ohne Adresse gibt es weder Gespräche mit dem Assistenten noch Einladungen von anderen
    if (!email) return;
    await wipeNegotiations(tx, Prisma.sql`SELECT "id" FROM "Negotiation" WHERE "organizationId" = ${organizationId} AND "customerEmail" = ${email}`);

    // War die Person bei jemand anderem nur eingeladen, bleibt dessen Termin mit seinen übrigen Angaben stehen
    const invited = await tx.booking.findMany({ where: { organizationId, attendees: { some: { email } } }, select: { id: true, notes: true, intakeAnswers: true } });
    await tx.attendee.deleteMany({ where: { email, bookingId: { in: invited.map((b) => b.id) } } });
    for (const { id, notes, intakeAnswers } of invited) {
      const answers = readAnswers(intakeAnswers);
      await tx.booking.update({ where: { id }, data: { notes: withoutAddress(notes, email), intakeAnswers: answers.length ? withoutAddress(answers, email) : undefined } });
    }
    const chats = await tx.$queryRaw<Pick<Negotiation, "id" | "apiMessages" | "transcript" | "participants" | "intakeAnswers">[]>`
      SELECT "id", "apiMessages", "transcript", "participants", "intakeAnswers" FROM "Negotiation"
      WHERE "organizationId" = ${organizationId} AND strpos(lower(concat("apiMessages", "transcript", "participants", "intakeAnswers")), ${email}) > 0`;
    for (const { id, participants, apiMessages, transcript, intakeAnswers } of chats) {
      const others = (participants as unknown as Participant[]).filter((p) => p.email !== email);
      const content = withoutAddress({ transcript, intakeAnswers, apiMessages: withoutThoughts(apiMessages as unknown as StoredMessage[]) }, email);
      await tx.negotiation.update({ where: { id }, data: { ...(content as Record<string, Prisma.InputJsonValue>), participants: others } });
    }
  }, { timeout: 30_000 });
}

/** So lange nach einer Änderung der Frist wird noch nichts gelöscht, damit sich ein Versehen korrigieren lässt */
export const RETENTION_GRACE_MS = DAY;

/** Löscht Kundendaten, deren Aufbewahrungsfrist vorbei ist. Läuft täglich (siehe src/lib/loop.ts). */
export async function eraseExpired(now = new Date()) {
  const settled = new Date(now.getTime() - RETENTION_GRACE_MS);
  const cutoff = Prisma.sql`${now}::timestamp - make_interval(months => o."retentionMonths")`;
  const active = Prisma.sql`o."retentionMonths" IS NOT NULL AND o."retentionSetAt" <= ${settled}`;
  const all = async (wipe: () => Promise<number>) => {
    let total = 0;
    for (;;) {
      const count = await wipe();
      total += count;
      if (count < BATCH) return total;
    }
  };
  const bookings = await all(() =>
    wipeBookings(
      db,
      Prisma.sql`SELECT b."id" FROM "Organization" o JOIN "Booking" b ON b."organizationId" = o."id"
        WHERE ${active} AND b."anonymizedAt" IS NULL AND b."endTime" < ${cutoff} LIMIT ${BATCH}`,
    ),
  );
  const negotiations = await all(() =>
    wipeNegotiations(
      db,
      Prisma.sql`SELECT n."id" FROM "Organization" o JOIN "Negotiation" n ON n."organizationId" = o."id" LEFT JOIN "Booking" b ON b."id" = n."bookingId"
        WHERE ${active} AND n."anonymizedAt" IS NULL AND n."updatedAt" < ${cutoff} AND (b."id" IS NULL OR b."endTime" < ${cutoff}) LIMIT ${BATCH}`,
    ),
  );
  return { bookings, negotiations };
}

/** Wie viele vergangene Termine sind bei dieser Frist schon jetzt betroffen? */
export function countExpired(organizationId: string, months: number, now = new Date()) {
  const before = new Date(now);
  before.setUTCMonth(before.getUTCMonth() - months);
  return db.booking.count({ where: { organizationId, anonymizedAt: null, endTime: { lt: before } } });
}
