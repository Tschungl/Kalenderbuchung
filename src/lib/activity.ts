import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import type { Actor } from "@/lib/bookingMails";
import { MAX_ROWS } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import type { parseEventTypeForm } from "@/lib/eventTypeForm";
import { formatDate } from "@/lib/mail";
import { both, type Both, type T } from "@/lib/texts/team";
import { formatTime } from "@/lib/zone";

/**
 * Protokoll: Wer hat in der Organisation was geändert? Es hilft, wenn plötzlich etwas anders ist, und es verrät, ob jemand
 * mit einem fremden Zugang da war. Sehen können es Inhaber und Admins, beim einzelnen Termin alle, die ihn sehen.
 * Namen von Kunden stehen nie darin. Das eigene Team ist nur als Kennung gespeichert, damit mit einem Zugang auch der Name
 * verschwindet.
 */

export const AREAS = { termine: both("Termine", "Appointments"), typen: both("Meeting-Typen", "Meeting types"), team: both("Team", "Team"), einstellungen: both("Einstellungen", "Settings"), integrationen: both("Integrationen", "Integrations"), kunden: both("Kundendaten", "Customer data") };
export type Area = keyof typeof AREAS;

/** So lange bleiben Einträge stehen (siehe cleanUp in src/lib/loop.ts) */
export const KEPT_DAYS = 365;

type Entry = {
  area: Area;
  /** Satz ohne den Namen davor, z.B. „hat den Termin an {0} übergeben“. {0}, {1} … stehen für `people`, Zeitpunkte schreibt `at`. */
  text: Both;
  /** Kennungen der Personen im Text */
  people?: string[];
  /** Termin oder Gruppe, um die es geht. Dort steht der Eintrag dann auch. */
  bookingId?: string;
};

/** Hält eine Änderung fest, die geklappt hat. Scheitert das Festhalten, bleibt es trotzdem bei der Änderung. `who`: jemand mit Konto oder in Worten, wer es war */
export async function note(organizationId: string, who: { id: string } | Program, { text, ...entry }: Entry) {
  try {
    await db.activity.create({ data: { organizationId, ...(isProgram(who) ? { actor: who.de } : { userId: who.id }), ...entry, text: text.de, textEn: text.en } });
  } catch (err) {
    console.error("[protokoll] Eintrag fehlt:", text.de, err);
  }
}

/** Zugriff über die REST-API */
export const PROGRAM = both("Ein anderes Programm", "Another program");
export const MAIL_LINK = both("Jemand mit dem Link aus der E-Mail", "Someone with the link from the email");
/** Direkt bei Google oder Outlook geändert, von wem, ist nicht zu sehen: „Im Kalender wurde der Termin …“ */
export const IN_CALENDAR = both("Im Kalender", "In the calendar,");

/** Wer kein Konto hat. In der Datenbank steht die deutsche Fassung. */
const ACTORS = [PROGRAM, MAIL_LINK, IN_CALENDAR];
type Program = (typeof ACTORS)[number];
const isProgram = (who: { id: string } | Program): who is Program => "de" in who;

type About = { organizationId: string; id?: string; groupId?: string | null };

/** Dasselbe für Termine. Fehlt `by`, hat jemand ohne Anmeldung den Link aus der Mail an die Gastgeber benutzt. */
export const noteBooking = ({ id, groupId, organizationId }: About, by: Partial<Actor> | undefined, text: Both, people?: string[]) =>
  note(organizationId, by?.userId ? { id: by.userId } : by ? PROGRAM : MAIL_LINK, { area: "termine", text, people, bookingId: groupId ?? id });

/** Zeitpunkt in einem Eintrag. Zu sehen ist er in der Zeitzone der Person, die das Protokoll liest. */
export const at = (time: Date) => `{${time.toISOString()}}`;

const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null));

/** Was sich unterscheidet, in Worten und jedes nur einmal. Was in `after` fehlt, bleibt, wie es war. */
export function changes<T extends string>(labels: Record<T, Both>, before: Record<NoInfer<T>, unknown>, after: Partial<Record<NoInfer<T>, unknown>>) {
  const changed = (Object.keys(labels) as T[]).filter((field) => after[field] !== undefined && !isDeepStrictEqual(plain(before[field]), plain(after[field])));
  const words = (language: keyof Both) => [...new Set(changed.map((field) => labels[field][language]))].join(", ");
  return changed.length ? both(words("de"), words("en")) : null;
}

/** Wie die Felder eines Meeting-Typs im Dashboard heißen */
export const TYPE_FIELDS: Record<keyof ReturnType<typeof parseEventTypeForm>["data"] | "hosts", Both> = {
  title: both("Titel", "title"),
  description: both("Beschreibung", "description"),
  slug: both("Adresse", "address"),
  language: both("Sprache", "language"),
  seats: both("Plätze", "places"),
  showSeats: both("Plätze", "places"),
  durationMin: both("Dauer", "duration"),
  moreDurations: both("Dauer", "duration"),
  active: both("Sichtbarkeit", "visibility"),
  listed: both("Sichtbarkeit", "visibility"),
  locationType: both("Ort", "location"),
  locationValue: both("Ort", "location"),
  mode: both("Gastgeber", "hosts"),
  hosts: both("Gastgeber", "hosts"),
  hostChoice: both("Gastgeber", "hosts"),
  requiresConfirmation: both("Bestätigung", "confirmation"),
  hours: both("Tage und Uhrzeiten", "days and times"),
  bookableFrom: both("Zeitraum", "period"),
  bookableUntil: both("Zeitraum", "period"),
  maxDaysAhead: both("Zeitraum", "period"),
  minNoticeMin: both("Mindestvorlauf", "minimum notice"),
  bufferBeforeMin: both("Pausen", "breaks"),
  bufferAfterMin: both("Pausen", "breaks"),
  slotStepMin: both("Startzeiten", "start times"),
  changeNoticeMin: both("Absagefrist", "cancellation deadline"),
  maxPerDay: both("Höchstzahl der Termine", "maximum number of appointments"),
  maxPerWeek: both("Höchstzahl der Termine", "maximum number of appointments"),
  maxGuests: both("Gäste", "guests"),
  intake: both("Fragen", "questions"),
  translation: both("Übersetzung", "translation"),
  customerNote: both("Hinweise zum Termin", "notes on the appointment"),
  redirectUrl: both("Weiterleitung", "redirect"),
  followUp: both("Nachricht nach dem Termin", "message after the appointment"),
  negotiation: both("KI-Assistent", "AI assistant"),
};

/** Wie die Felder der Gestaltung heißen */
export const LOOK_FIELDS = {
  logoUrl: both("Logo", "logo"),
  brandColor: both("Farbe", "colour"),
  fontStyle: both("Schrift", "font"),
  buttonStyle: both("Knöpfe", "buttons"),
  pageTheme: both("Hintergrund", "background"),
  welcomeTitle: both("Begrüßung", "welcome text"),
  welcomeText: both("Begrüßung", "welcome text"),
  confirmationText: both("Text nach der Buchung", "text after booking"),
  language: both("Sprache", "language"),
  salutation: both("Anrede", "form of address"),
};

/** Zeile im Protokoll, mit den heutigen Namen. `userId` fehlt, wenn es niemand mit Konto war. */
export type Activity = { id: number; at: Date; userId: string | null; /** Wer ohne Konto, die deutsche Fassung aus ACTORS */ actor: string; who: string; text: string; bookingId: string | null };

/** Die neuesten Einträge zuerst */
export async function readActivity(where: Prisma.ActivityWhereInput, take: number, timeZone: string, t: T): Promise<Activity[]> {
  const entries = await db.activity.findMany({ where, orderBy: { id: "desc" }, take });
  const ids = [...new Set(entries.flatMap(({ people, userId }) => [...people, ...(userId ? [userId] : [])]))];
  const people = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(people.map((p) => [p.id, p.name ?? p.email]));
  const nameOf = (id: string) => names.get(id) ?? t("Ehemaliges Mitglied", "Former member");
  const time = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : t(`${formatDate(date, timeZone, t.locale)} um ${formatTime(date.getTime(), timeZone)} Uhr`, `${formatDate(date, timeZone, t.locale)} at ${formatTime(date.getTime(), timeZone)}`);
  };
  return entries.map(({ id, at, userId, actor, text, textEn, people, bookingId }) => ({
    id,
    at,
    userId,
    actor: actor ?? "",
    who: userId ? nameOf(userId) : t(ACTORS.find((a) => a.de === actor) ?? PROGRAM),
    text: t(text, textEn ?? text).replace(/\{(\d)\}/g, (all, i) => (people[i] ? nameOf(people[i]) : all)).replace(/\{(\d{4}-\d\d-\d\dT[\d:.]+Z)\}/g, (_, iso) => time(iso)),
    bookingId,
  }));
}

/** Was das Team an einem Termin geändert hat, auch bevor er verschoben wurde. Beim Verschieben entsteht eine neue Buchung. */
export async function historyOf(id: string, timeZone: string, t: T) {
  const versions = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE version AS (
      SELECT "id", "rescheduledFromId" FROM "Booking" WHERE "id" = ${id}
      UNION
      SELECT b."id", b."rescheduledFromId" FROM "Booking" b JOIN version ON b."id" = version."rescheduledFromId"
    )
    SELECT "id" FROM version`;
  return readActivity({ bookingId: { in: versions.map((b) => b.id) } }, MAX_ROWS, timeZone, t);
}

/** Wer seinen Zugang löscht, dessen Adresse verschwindet auch aus alten Einträgen, z.B. aus dem über die Einladung. */
export async function forgetAddress(tx: Prisma.TransactionClient, email: string) {
  // Mit den Leerzeichen drumherum, sonst träfe anna@firma.de auch hanna@firma.de
  const word = ` ${email.toLowerCase()} `;
  await tx.$executeRaw`UPDATE "Activity" SET "text" = replace("text", ${word}, ' eine gelöschte Adresse '), "textEn" = replace("textEn", ${word}, ' a deleted address ') WHERE strpos("text", ${word}) > 0`;
}
