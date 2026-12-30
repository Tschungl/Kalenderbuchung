import { z } from "zod";
import { MAX_DURATION_MIN } from "@/lib/availability";
import { mentionsLink } from "@/lib/links";
import { MAX_OPTIONS } from "@/lib/questionKinds";
import { errorTexts, type ErrorText } from "@/lib/texts/errors";

/** Gemeinsame Prüfungen für alles, was Kunden, Gastgeber und die REST-API eingeben. */

export function isTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("de-DE", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export const timeZoneSchema = z.string().max(64).refine(isTimeZone, "Unbekannte Zeitzone");

/** Namen landen in Mails an Dritte: keine Links und Steuerzeichen, sonst ließe sich darüber Werbung verschicken. */
const cleanText = (s: string) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();

const NAME_WITH_LINK = errorTexts("DE").nameWithLink;

export const nameSchema = z
  .string()
  .transform(cleanText)
  .pipe(z.string().min(1).max(120).refine((s) => !mentionsLink(s), NAME_WITH_LINK));

/**
 * Firma des Kunden, freiwillig. Namen wie „Muster.de GmbH“ sind erlaubt: Mails an Dritte nennen die Firma nicht,
 * und aus Kalendereinladungen nimmt `withoutLinks` alles heraus, was ein Link sein könnte.
 */
export const companySchema = z.string().transform(cleanText).pipe(z.string().max(120)).optional();

/** Link, der auf öffentlichen Seiten steht: nur http(s), nie javascript: oder data: */
export const webLinkSchema = z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/, hostname: z.regexes.domain }));

/** Immer klein geschrieben, damit alle Termine einer Person zusammenfinden (siehe src/lib/customers.ts) */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const guestsSchema = z
  .array(z.union([emailSchema, z.object({ email: emailSchema, name: nameSchema.optional() })]))
  .max(20)
  .default([]);

/** Antworten auf eigene Fragen des Gastgebers, je Fragen-ID. Ob sie zur Frage passen, prüft `collectAnswers`. */
export const answersSchema = z
  .record(
    z.string().max(40),
    z.union([z.string().max(4000), z.boolean(), z.array(z.string().max(300)).max(MAX_OPTIONS), z.object({ email: emailSchema, name: nameSchema.optional() })]),
  )
  .refine((answers) => Object.keys(answers).length <= 50, "Zu viele Antworten")
  .default({});

/** Mit Jahren weit außerhalb davon können Datenbank und Kalender nichts anfangen */
const [FIRST_DAY, LAST_DAY] = [Date.UTC(2000, 0), Date.UTC(2200, 0)];

const toDate = (pattern: RegExp, message: string) =>
  z
    .string()
    .max(40)
    .regex(pattern, message)
    .transform((s) => new Date(s))
    // Ein ungültiges Datum (NaN) fällt hier auch durch
    .refine((d) => d.getTime() >= FIRST_DAY && d.getTime() < LAST_DAY, message);

/** Zeitpunkt als ISO-Text mit Zeitzone. Ohne Zeitzone wäre unklar, welche Uhrzeit gemeint ist. */
export const instantSchema = toDate(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/,
  "Zeit bitte im ISO-Format mit Zeitzone angeben, z.B. 2027-01-13T10:00:00Z",
);

/** Für Filter reicht auch ein Datum ohne Uhrzeit. */
export const dayOrInstantSchema = toDate(/^\d{4}-\d{2}-\d{2}(T\S+)?$/, "Datum bitte im ISO-Format angeben, z.B. 2027-01-13");

/** Gewählte Länge in Minuten. Ob es sie bei diesem Meeting-Typ gibt, prüft `withDuration`. */
export const durationSchema = z.number().int().min(1).max(MAX_DURATION_MIN);

/** Lösung der Bot-Prüfung (siehe src/lib/security/botCheck.ts) */
export const proofSchema = z.string().max(400).optional();

/** Angaben zu einer Buchung, gleich für Buchungsseite und REST-API */
export const bookingFields = {
  start: instantSchema,
  name: nameSchema,
  email: emailSchema,
  company: companySchema,
  timeZone: timeZoneSchema.default("Europe/Berlin"),
  guests: guestsSchema,
  notes: z.string().trim().max(2000).optional(),
  answers: answersSchema,
  /** Der Kunde ist mit einer Nachricht nach dem Termin einverstanden (siehe src/lib/followUp.ts) */
  followUpAllowed: z.boolean().default(false),
};

/** Kurze Meldung für Kunden aus einer fehlgeschlagenen Prüfung, z.B. "Bitte Eingaben prüfen: E-Mail" */
export function issueText(error: z.ZodError): ErrorText {
  if (error.issues.some((i) => i.message === NAME_WITH_LINK)) return (tx) => tx.nameWithLink;
  const fields = [...new Set(error.issues.map((i) => String(i.path[0])))];
  return (tx) => tx.checkInput(fields.flatMap((field) => tx.fields[field] ?? []));
}
