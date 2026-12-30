import { isDeepStrictEqual } from "node:util";
import type { Prisma } from "@prisma/client";
import type { Actor } from "@/lib/bookingMails";
import { MAX_ROWS } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import type { parseEventTypeForm } from "@/lib/eventTypeForm";
import { formatDate } from "@/lib/mail";
import { formatTime } from "@/lib/zone";

/**
 * Protokoll: Wer hat in der Organisation was geändert? Es hilft, wenn plötzlich etwas anders ist, und es verrät, ob jemand
 * mit einem fremden Zugang da war. Sehen können es Inhaber und Admins, beim einzelnen Termin alle, die ihn sehen.
 * Namen von Kunden stehen nie darin. Das eigene Team ist nur als Kennung gespeichert, damit mit einem Zugang auch der Name
 * verschwindet.
 */

export const AREAS = { termine: "Termine", typen: "Meeting-Typen", team: "Team", einstellungen: "Einstellungen", integrationen: "Integrationen", kunden: "Kundendaten" };
export type Area = keyof typeof AREAS;

/** So lange bleiben Einträge stehen (siehe cleanUp in src/lib/loop.ts) */
export const KEPT_DAYS = 365;

type Entry = {
  area: Area;
  /** Satz ohne den Namen davor, z.B. „hat den Termin an {0} übergeben“. {0}, {1} … stehen für `people`, Zeitpunkte schreibt `at`. */
  text: string;
  /** Kennungen der Personen im Text */
  people?: string[];
  /** Termin oder Gruppe, um die es geht. Dort steht der Eintrag dann auch. */
  bookingId?: string;
};

/** Hält eine Änderung fest, die geklappt hat. Scheitert das Festhalten, bleibt es trotzdem bei der Änderung. `who`: jemand mit Konto oder in Worten, wer es war */
export async function note(organizationId: string, who: { id: string } | string, entry: Entry) {
  try {
    await db.activity.create({ data: { organizationId, ...(typeof who === "string" ? { actor: who } : { userId: who.id }), ...entry } });
  } catch (err) {
    console.error("[protokoll] Eintrag fehlt:", entry.text, err);
  }
}

/** Zugriff über die REST-API */
export const PROGRAM = "Ein anderes Programm";
export const MAIL_LINK = "Jemand mit dem Link aus der E-Mail";
/** Direkt bei Google oder Outlook geändert, von wem, ist nicht zu sehen: „Im Kalender wurde der Termin …“ */
export const IN_CALENDAR = "Im Kalender";

type About = { organizationId: string; id?: string; groupId?: string | null };

/** Dasselbe für Termine. Fehlt `by`, hat jemand ohne Anmeldung den Link aus der Mail an die Gastgeber benutzt. */
export const noteBooking = ({ id, groupId, organizationId }: About, by: Partial<Actor> | undefined, text: string, people?: string[]) =>
  note(organizationId, by?.userId ? { id: by.userId } : by ? PROGRAM : MAIL_LINK, { area: "termine", text, people, bookingId: groupId ?? id });

/** Zeitpunkt in einem Eintrag. Zu sehen ist er in der Zeitzone der Person, die das Protokoll liest. */
export const at = (time: Date) => `{${time.toISOString()}}`;

const plain = (value: unknown) => JSON.parse(JSON.stringify(value ?? null));

/** Was sich unterscheidet, in Worten und jedes nur einmal. Was in `after` fehlt, bleibt, wie es war. */
export function changes<T extends string>(labels: Record<T, string>, before: Record<NoInfer<T>, unknown>, after: Partial<Record<NoInfer<T>, unknown>>) {
  const changed = (Object.keys(labels) as T[]).filter((field) => after[field] !== undefined && !isDeepStrictEqual(plain(before[field]), plain(after[field])));
  return [...new Set(changed.map((field) => labels[field]))].join(", ");
}

/** Wie die Felder eines Meeting-Typs im Dashboard heißen */
export const TYPE_FIELDS: Record<keyof ReturnType<typeof parseEventTypeForm>["data"] | "hosts", string> = {
  title: "Titel",
  description: "Beschreibung",
  slug: "Adresse",
  language: "Sprache",
  seats: "Plätze",
  showSeats: "Plätze",
  durationMin: "Dauer",
  moreDurations: "Dauer",
  active: "Sichtbarkeit",
  listed: "Sichtbarkeit",
  locationType: "Ort",
  locationValue: "Ort",
  mode: "Gastgeber",
  hosts: "Gastgeber",
  hostChoice: "Gastgeber",
  requiresConfirmation: "Bestätigung",
  hours: "Tage und Uhrzeiten",
  bookableFrom: "Zeitraum",
  bookableUntil: "Zeitraum",
  maxDaysAhead: "Zeitraum",
  minNoticeMin: "Mindestvorlauf",
  bufferBeforeMin: "Pausen",
  bufferAfterMin: "Pausen",
  slotStepMin: "Startzeiten",
  changeNoticeMin: "Absagefrist",
  maxPerDay: "Höchstzahl der Termine",
  maxPerWeek: "Höchstzahl der Termine",
  maxGuests: "Gäste",
  intake: "Fragen",
  translation: "Übersetzung",
  customerNote: "Hinweise zum Termin",
  redirectUrl: "Weiterleitung",
  followUp: "Nachricht nach dem Termin",
  negotiation: "KI-Assistent",
};

/** Wie die Felder der Gestaltung heißen */
export const LOOK_FIELDS = {
  logoUrl: "Logo",
  brandColor: "Farbe",
  fontStyle: "Schrift",
  buttonStyle: "Knöpfe",
  pageTheme: "Hintergrund",
  welcomeTitle: "Begrüßung",
  welcomeText: "Begrüßung",
  confirmationText: "Text nach der Buchung",
  language: "Sprache",
  salutation: "Anrede",
};

/** Zeile im Protokoll, mit den heutigen Namen. `userId` fehlt, wenn es niemand mit Konto war. */
export type Activity = { id: number; at: Date; userId: string | null; who: string; text: string; bookingId: string | null };

/** Die neuesten Einträge zuerst */
export async function readActivity(where: Prisma.ActivityWhereInput, take: number, timeZone: string): Promise<Activity[]> {
  const entries = await db.activity.findMany({ where, orderBy: { id: "desc" }, take });
  const ids = [...new Set(entries.flatMap(({ people, userId }) => [...people, ...(userId ? [userId] : [])]))];
  const people = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const names = new Map(people.map((p) => [p.id, p.name ?? p.email]));
  const nameOf = (id: string) => names.get(id) ?? "Ehemaliges Mitglied";
  const time = (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : `${formatDate(date, timeZone)} um ${formatTime(date.getTime(), timeZone)} Uhr`;
  };
  return entries.map(({ id, at, userId, actor, text, people, bookingId }) => ({
    id,
    at,
    userId,
    who: userId ? nameOf(userId) : (actor ?? PROGRAM),
    text: text.replace(/\{(\d)\}/g, (all, i) => (people[i] ? nameOf(people[i]) : all)).replace(/\{(\d{4}-\d\d-\d\dT[\d:.]+Z)\}/g, (_, iso) => time(iso)),
    bookingId,
  }));
}

/** Was das Team an einem Termin geändert hat, auch bevor er verschoben wurde. Beim Verschieben entsteht eine neue Buchung. */
export async function historyOf(id: string, timeZone: string) {
  const versions = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE version AS (
      SELECT "id", "rescheduledFromId" FROM "Booking" WHERE "id" = ${id}
      UNION
      SELECT b."id", b."rescheduledFromId" FROM "Booking" b JOIN version ON b."id" = version."rescheduledFromId"
    )
    SELECT "id" FROM version`;
  return readActivity({ bookingId: { in: versions.map((b) => b.id) } }, MAX_ROWS, timeZone);
}

/** Wer seinen Zugang löscht, dessen Adresse verschwindet auch aus alten Einträgen, z.B. aus dem über die Einladung. */
export async function forgetAddress(tx: Prisma.TransactionClient, email: string) {
  // Mit den Leerzeichen drumherum, sonst träfe anna@firma.de auch hanna@firma.de
  const word = ` ${email.toLowerCase()} `;
  await tx.$executeRaw`UPDATE "Activity" SET "text" = replace("text", ${word}, ' eine gelöschte Adresse ') WHERE strpos("text", ${word}) > 0`;
}
