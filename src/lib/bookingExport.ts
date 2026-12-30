import { Prisma } from "@prisma/client";
import { statusLabel } from "@/lib/bookingStatus";
import { CSV_START, csvRow } from "@/lib/csv";
import { db } from "@/lib/db";
import { readAnswers } from "@/lib/intake";
import { both, type T } from "@/lib/texts/team";
import { dayInZone, formatTime } from "@/lib/zone";

const BATCH = 500;
const HEAD = [
  both("Datum", "Date"), both("Beginn", "Start"), both("Ende", "End"), both("Meeting-Typ", "Meeting type"), both("Status", "Status"), both("Kunde", "Customer"), both("Firma", "Company"), both("E-Mail", "Email"), both("Telefon", "Phone"), both("Weitere Teilnehmer", "Other participants"), both("Gastgeber", "Host"), both("Anliegen", "Subject"),
  both("Gebucht am", "Booked on"), both("Eingetragen von", "Added by"), both("Grund der Absage", "Reason for cancellation"),
];

const day = (at: Date, timeZone: string) => dayInZone(at.getTime(), timeZone).split("-").reverse().join(".");
const person = (p: { name: string | null; email: string | null }) => (p.name && p.name !== p.email ? `${p.name} <${p.email}>` : (p.email ?? ""));

/** Lädt eine lange Liste in Portionen, damit sie wenig Speicher braucht */
async function* batches<T extends { id: string }>(load: (page: { take: number; cursor?: { id: string }; skip?: number }) => Promise<T[]>) {
  let last: string | undefined;
  for (;;) {
    const rows = await load({ take: BATCH, ...(last ? { cursor: { id: last }, skip: 1 } : {}) });
    if (rows.length) yield rows;
    if (rows.length < BATCH) return;
    last = rows[rows.length - 1].id;
  }
}

/** Fragen, zu denen es Antworten gibt. Jede bekommt eine eigene Spalte. */
async function answeredQuestions(where: Prisma.BookingWhereInput, orderBy: Prisma.BookingOrderByWithRelationInput[]) {
  const questions = new Set<string>();
  const answered: Prisma.BookingWhereInput = { AND: [where, { intakeAnswers: { not: Prisma.DbNull } }] };
  for await (const rows of batches((page) => db.booking.findMany({ where: answered, select: { id: true, intakeAnswers: true }, orderBy, ...page }))) {
    for (const row of rows) for (const a of readAnswers(row.intakeAnswers)) questions.add(a.question);
  }
  return [...questions];
}

/** Buchungen als CSV, Stück für Stück. Zeiten stehen in der Zeitzone der Person, die exportiert. */
export async function* bookingTable(where: Prisma.BookingWhereInput, { newestFirst, timeZone }: { newestFirst: boolean; timeZone: string }, t: T) {
  const order = newestFirst ? "desc" : "asc";
  const orderBy: Prisma.BookingOrderByWithRelationInput[] = [{ startTime: order }, { id: order }];
  const questions = await answeredQuestions(where, orderBy);
  yield CSV_START + csvRow([...HEAD.map((text) => t(text)), ...questions]);

  const people = new Map<string, string>();
  const select = {
    id: true, startTime: true, endTime: true, status: true, notes: true, createdAt: true, cancelReason: true, closedBy: true, noShowAt: true, intakeAnswers: true, hostId: true, coHostIds: true,
    eventType: { select: { title: true } },
    attendees: { select: { name: true, email: true, company: true, phone: true, isGuest: true } },
    enteredBy: { select: { name: true, email: true } },
  } satisfies Prisma.BookingSelect;
  for await (const rows of batches((page) => db.booking.findMany({ where, select, orderBy, ...page }))) {
    const unknown = new Set(rows.flatMap((b) => [b.hostId, ...b.coHostIds]).filter((id) => !people.has(id)));
    if (unknown.size) {
      const users = await db.user.findMany({ where: { id: { in: [...unknown] } }, select: { id: true, name: true, email: true } });
      for (const u of users) people.set(u.id, u.name ?? u.email ?? "");
    }
    yield rows
      .map((b) => {
        const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
        const answers = new Map(readAnswers(b.intakeAnswers).map((a) => [a.question, a.answer]));
        return csvRow([
          day(b.startTime, timeZone),
          formatTime(b.startTime.getTime(), timeZone),
          formatTime(b.endTime.getTime(), timeZone),
          b.eventType.title,
          t(statusLabel(b)),
          customer?.name,
          customer?.company,
          customer?.email,
          customer?.phone,
          b.attendees.filter((a) => a !== customer).map(person).join(", "),
          [b.hostId, ...b.coHostIds].map((id) => people.get(id)).filter(Boolean).join(", "),
          b.notes,
          `${day(b.createdAt, timeZone)} ${formatTime(b.createdAt.getTime(), timeZone)}`,
          b.enteredBy?.name ?? b.enteredBy?.email,
          b.cancelReason,
          ...questions.map((q) => answers.get(q)),
        ]);
      })
      .join("");
  }
}
