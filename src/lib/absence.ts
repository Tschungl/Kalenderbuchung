import { Prisma } from "@prisma/client";
import { CANCEL, FIELD, MAX_SETTLED, propose, type Days, type Option, type Outcome } from "@/lib/absencePlan";
import { earliestStart, type DateOverride, type WeeklyHours } from "@/lib/availability";
import { cancelBooking } from "@/lib/booking";
import { BOOKING_DETAILS, findAppointment, type BookingDetails } from "@/lib/bookingEffects";
import { hostedBy } from "@/lib/bookingFilter";
import type { Actor } from "@/lib/bookingMails";
import { OPEN_STATUS, bookingPath } from "@/lib/bookingStatus";
import { addDays } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { groupPath, takenByGroup } from "@/lib/group";
import { cancelGroup } from "@/lib/groupActions";
import { candidatesForAll, handOver, hasOneHost } from "@/lib/handover";
import { formatDateTime } from "@/lib/mail";
import { inParallel } from "@/lib/parallel";
import { MAX_OVERRIDES, groupOverrides } from "@/lib/schedule";
import { seatsText } from "@/lib/seats";
import { both, type Both, type T } from "@/lib/texts/team";
import { dayInZone, instantInZone } from "@/lib/zone";

/**
 * Jemand ist wegen Urlaub oder Krankheit nicht da: alle Termine dieser Zeit auf einmal übergeben oder absagen und neue
 * Buchungen verhindern. Das Auswählen und Vorschlagen steht in src/lib/absencePlan.ts.
 */

/** So viele Termine werden gleichzeitig übergeben oder abgesagt. Jeder braucht mehrere Kalender-Anfragen. */
const AT_ONCE = 5;
/** So viele eingetragene Abwesenheiten zeigt die Übersicht */
const MAX_LISTED = 30;

const PERSON = { id: true, name: true, email: true, timeZone: true, schedule: true, _count: { select: { memberships: true } } } satisfies Prisma.UserSelect;
export type Person = Prisma.UserGetPayload<{ select: typeof PERSON }>;
export const nameOf = (person: { name: string | null; email: string | null }) => person.name ?? person.email ?? "–";

/** Ein Tag Abwesenheit dauert von Mitternacht bis Mitternacht, wo die Person arbeitet. */
const zoneOf = (person: Pick<Person, "timeZone" | "schedule">) => person.schedule?.timeZone ?? person.timeZone;
export const todayOf = (person: Pick<Person, "timeZone" | "schedule">) => dayInZone(nowMs(), zoneOf(person));

type Who = { organizationId: string; userId: string; manager: boolean };

/** Inhaber und Admins regeln Abwesenheiten für alle im Team, andere nur ihre eigenen. `null`: darf nicht oder gibt es nicht. */
export async function absentPerson({ organizationId, userId, manager }: Who, wanted: string): Promise<Person | null> {
  const id = wanted || userId;
  if (id !== userId && !manager) return null;
  return db.user.findFirst({ where: { id, memberships: { some: { organizationId } } }, select: PERSON });
}

/** Von Mitternacht bis Mitternacht. `after`: Was schon begonnen hat, lässt sich nicht mehr übergeben oder absagen. */
function boundsOf(person: Person, { from, to }: Days) {
  const [start, end] = [from, addDays(to, 1)].map((day) => new Date(instantInZone(day, "00:00", zoneOf(person))));
  return { start, end, after: new Date(Math.max(nowMs(), earliestStart(start).getTime())) };
}

/** Kommende Termine und offene Anfragen einer Person, die in diese Tage hineinreichen */
function during(organizationId: string, person: Person, days: Days): Prisma.BookingWhereInput {
  const { start, end, after } = boundsOf(person, days);
  return { ...hostedBy(person.id), organizationId, status: { in: OPEN_STATUS }, startTime: { gt: after, lt: end }, endTime: { gt: start } };
}

/** Wie viele solche Termine es in jeder dieser Abwesenheiten gibt, mit einer einzigen Abfrage */
async function countDuring(organizationId: string, absences: { person: Person; days: Days }[]): Promise<number[]> {
  if (!absences.length) return [];
  const rows = absences.map(({ person, days }, i) => {
    const { start, end, after } = boundsOf(person, days);
    return Prisma.sql`(${i}::int, ${person.id}, ${after}::timestamp, ${start}::timestamp, ${end}::timestamp)`;
  });
  const found = await db.$queryRaw<{ i: number; open: number }[]>`
    SELECT a.i, count(DISTINCT coalesce(b."groupId", b."id"))::int AS open
    FROM (VALUES ${Prisma.join(rows)}) AS a (i, person, after, start, "end")
    JOIN "Booking" b ON b."organizationId" = ${organizationId} AND (b."hostId" = a.person OR a.person = ANY (b."coHostIds"))
      AND b."status" IN ('PENDING', 'CONFIRMED') AND b."startTime" > a.after AND b."startTime" < a."end" AND b."endTime" > a.start
    GROUP BY a.i`;
  const open = new Map(found.map((f) => [f.i, f.open]));
  return absences.map((_, i) => open.get(i) ?? 0);
}

export type Case = {
  /** Kennung der Buchung oder des Gruppentermins */
  key: string;
  href: string;
  /** ms seit 1970 */
  start: number;
  end: number;
  title: string;
  /** Name des Kunden, bei Gruppen die belegten Plätze */
  who: string;
  /** Wer übernehmen könnte. Leer: Es geht nur eine Absage. */
  options: Option[];
  /** Kennung der vorgeschlagenen Person oder leer */
  proposal: string;
  /** Was vor der Entscheidung zu wissen ist, z.B. warum sich der Termin nicht übergeben lässt */
  note?: string;
  /** Hier ist zuerst etwas anderes zu tun */
  first?: { text: string; label: string; href: string };
};

/** Die nächsten Termine dieser Zeit mit einem Vorschlag, wer sie übernimmt. `total` zählt alle, auch die übrigen. */
export async function casesDuring(organizationId: string, person: Person, days: Days, t: T): Promise<{ cases: Case[]; total: number }> {
  const where = during(organizationId, person, days);
  const [single, singles, groups] = await Promise.all([
    db.booking.findMany({ where: { ...where, groupId: null }, include: BOOKING_DETAILS, orderBy: [{ startTime: "asc" }, { id: "asc" }], take: MAX_SETTLED }),
    db.booking.count({ where: { ...where, groupId: null } }),
    // Ein Kurs hat schnell hundert Buchungen, gebraucht wird irgendeine davon
    db.booking.groupBy({ by: ["groupId"], where: { ...where, groupId: { not: null } }, _min: { id: true, startTime: true }, orderBy: { _min: { startTime: "asc" } } }),
  ]);
  const near = groups.slice(0, MAX_SETTLED);
  const [oneEach, taken, asked] = await Promise.all([
    near.length ? db.booking.findMany({ where: { id: { in: near.map((g) => g._min.id!) } }, include: BOOKING_DETAILS }) : [],
    takenByGroup(near.map((g) => g.groupId!)),
    db.booking.findMany({ where: { rescheduledFromId: { in: single.map((b) => b.id) }, status: "PENDING" }, select: { id: true, rescheduledFromId: true } }),
  ]);
  const bookings = [...single, ...oneEach].sort((a, b) => a.startTime.getTime() - b.startTime.getTime() || a.id.localeCompare(b.id)).slice(0, MAX_SETTLED);

  const requestFor = new Map(asked.map((r) => [r.rescheduledFromId, r.id]));
  const first = (b: BookingDetails) => {
    if (b.status === "PENDING") return { text: t("Diese Anfrage wartet noch auf eine Antwort.", "This request is still waiting for an answer."), label: t("Anfrage beantworten", "Answer request"), href: bookingPath(b.id) };
    const request = requestFor.get(b.id);
    return request && { text: t("Der Kunde hat eine andere Zeit angefragt.", "The customer has requested another time."), label: t("Anfrage beantworten", "Answer request"), href: bookingPath(request) };
  };
  const options = await candidatesForAll(bookings.filter((b) => !first(b) && hasOneHost(b)));
  const found = bookings.map((b): Case => ({
    key: b.groupId ?? b.id,
    href: b.groupId ? groupPath(b.groupId) : bookingPath(b.id),
    start: b.startTime.getTime(),
    end: b.endTime.getTime(),
    title: b.eventType.title,
    who: b.groupId ? `${seatsText(b.eventType.seats, taken.get(b.groupId) ?? 0, t)} ${t("Plätzen belegt", "places taken")}` : ((b.attendees.find((a) => !a.isGuest) ?? b.attendees[0])?.name ?? t("Ohne Namen", "No name")),
    options: options.get(b.id) ?? [],
    proposal: "",
    note: !hasOneHost(b) ? t("Hier sind mehrere Gastgeber dabei. Eine Absage gilt für alle.", "There are several hosts here. A cancellation applies to everyone.") : b.hostWished ? t("Der Kunde hat sich diese Person ausgesucht.", "The customer chose this person.") : undefined,
    first: first(b) || undefined,
  }));
  const plan = propose(found);
  return { cases: found.map((c) => ({ ...c, proposal: plan.get(c.key) ?? "" })), total: singles + groups.length };
}

/** Was im Formular gewählt wurde: Kennung des Termins und wer übernimmt, oder CANCEL */
export const readChoices = (formData: FormData) =>
  [...formData].flatMap(([name, to]) => (name.startsWith(FIELD) && typeof to === "string" && to ? [{ key: name.slice(FIELD.length), to }] : [])).slice(0, MAX_SETTLED);

type Settle = {
  by: Actor;
  /** Liest nur, wer übernimmt */
  note?: string;
  /** Steht in der Absage an die Kunden */
  reason?: string;
  /** Für die Zeiten in der Meldung */
  timeZone: string;
};

/** Übergibt oder sagt ab, was gewählt wurde. Ein Termin, bei dem es nicht klappt, hält die anderen nicht auf. */
export async function settle(organizationId: string, person: { id: string }, choices: { key: string; to: string }[], { by, note, reason, timeZone }: Settle): Promise<Omit<Outcome, "blocked">> {
  const outcome = { handed: 0, cancelled: 0, failed: [] as Both[] };
  await inParallel(choices, AT_ONCE, async ({ key, to }) => {
    const found = await findAppointment(organizationId, key);
    if (!found || ![found.booking.hostId, ...found.booking.coHostIds].includes(person.id)) {
      outcome.failed.push(both("Ein Termin wurde inzwischen geändert.", "An appointment has been changed in the meantime."));
      return;
    }
    const { booking, whole } = found;
    try {
      if (to !== CANCEL) {
        await handOver(booking, to, by, note);
        outcome.handed++;
      } else {
        await (whole ? cancelGroup(booking, { by, reason }) : cancelBooking(booking.manageToken, { by, reason }));
        outcome.cancelled++;
      }
    } catch (err) {
      if (!(err instanceof UserError)) console.error(`[abwesenheit] Termin ${key}`, err);
      const reason = err instanceof UserError ? err.both : both("Das hat nicht geklappt.", "That didn’t work.");
      outcome.failed.push(both(`${formatDateTime(booking.startTime, timeZone, "de-DE")}: ${reason.de}`, `${formatDateTime(booking.startTime, timeZone, "en-GB")}: ${reason.en}`));
    }
  });
  return outcome;
}

// ---------- Keine neuen Buchungen ----------

const ownDays = (person: Pick<Person, "schedule">) => (person.schedule?.overrides ?? []) as DateOverride[];

/** An all diesen Tagen ist schon eingetragen, dass niemand buchen kann */
export function isBlocked(person: Pick<Person, "schedule">, { from, to }: Days): boolean {
  const free = new Set(ownDays(person).filter((o) => !o.intervals.length).map((o) => o.date));
  for (let day = from; day <= to; day = addDays(day, 1)) if (!free.has(day)) return false;
  return true;
}

/** Ohne eigene Zeiten bietet die Buchungsseite ohnehin nichts an */
export const isBookable = ({ schedule }: Pick<Person, "schedule">) =>
  !!schedule && (Object.keys(schedule.weekly as WeeklyHours).length > 0 || ownDays({ schedule }).some((o) => o.intervals.length > 0));

/** Die Verfügbarkeit gilt in allen Organisationen einer Person. Ist sie noch woanders, ändert nur sie selbst etwas daran. */
export const mayBlock = (person: Person, userId: string) => person.id === userId || person._count.memberships === 1;

async function changeDays(person: Person, change: (own: DateOverride[]) => DateOverride[]) {
  await db.$transaction(async (tx) => {
    // Speichert jemand gerade die Verfügbarkeit, zählt der Stand danach
    const [row] = await tx.$queryRaw<{ overrides: DateOverride[] | null }[]>`SELECT "overrides" FROM "Schedule" WHERE "userId" = ${person.id} FOR UPDATE`;
    if (!row) return;
    const today = todayOf(person);
    const overrides = change((row.overrides ?? []).filter((o) => o.date >= today)).sort((a, b) => a.date.localeCompare(b.date));
    if (overrides.length > MAX_OVERRIDES) throw new UserError("Das sind zu viele Tage auf einmal. Wähle bitte einen kürzeren Zeitraum.", "That is too many days at once. Please choose a shorter period.");
    await tx.schedule.update({ where: { userId: person.id }, data: { overrides } });
  });
}

/** An diesen Tagen kann niemand mehr buchen. Andere Zeiten, die dort eingetragen waren, fallen weg. */
export const blockDays = (person: Person, { from, to }: Days) =>
  changeDays(person, (own) => {
    const days: DateOverride[] = [];
    for (let date = from; date <= to; date = addDays(date, 1)) days.push({ date, intervals: [] });
    return [...own.filter((o) => o.date < from || o.date > to), ...days];
  });

/** Danach gelten an diesen Tagen wieder die Wochenzeiten. */
export const releaseDays = (person: Person, { from, to }: Days) => changeDays(person, (own) => own.filter((o) => o.date < from || o.date > to || o.intervals.length > 0));

export type Absence = {
  person: { id: string; name: string };
  days: Days;
  /** Termine in dieser Zeit, die noch niemand übernommen hat */
  open: number;
};

/** Eingetragene Abwesenheiten ab heute, die nächste zuerst. `only`: nur die dieser Person */
export async function plannedAbsences(organizationId: string, only?: string): Promise<Absence[]> {
  const people = await db.user.findMany({ where: { id: only, memberships: { some: { organizationId } } }, select: PERSON });
  const absences = people
    .flatMap((person) => groupOverrides(ownDays(person), todayOf(person)).filter((e) => !e.intervals.length).map(({ from, to }) => ({ person, days: { from, to } })))
    .sort((a, b) => a.days.from.localeCompare(b.days.from) || nameOf(a.person).localeCompare(nameOf(b.person)))
    .slice(0, MAX_LISTED);
  const open = await countDuring(organizationId, absences);
  return absences.map(({ person, days }, i) => ({ person: { id: person.id, name: nameOf(person) }, days, open: open[i] }));
}
