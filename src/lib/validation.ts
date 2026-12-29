import { z } from "zod";
import { MAX_OPTIONS } from "@/lib/questionKinds";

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
const LINK = /https?:|www\.|:\/\/|\b[a-z0-9-]+\.(com|net|org|info|biz|ru|cn|xyz|top|io|link|click|shop|online|site)\b/i;
const cleanText = (s: string) => s.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();

export const nameSchema = z
  .string()
  .transform(cleanText)
  .pipe(z.string().min(1).max(120).refine((s) => !LINK.test(s), "Bitte einen Namen ohne Internetadresse angeben"));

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

const toDate = (pattern: RegExp, message: string) =>
  z
    .string()
    .max(40)
    .regex(pattern, message)
    .transform((s) => new Date(s))
    .refine((d) => !Number.isNaN(d.getTime()), message);

/** Zeitpunkt als ISO-Text mit Zeitzone. Ohne Zeitzone wäre unklar, welche Uhrzeit gemeint ist. */
export const instantSchema = toDate(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/,
  "Zeit bitte im ISO-Format mit Zeitzone angeben, z.B. 2027-01-13T10:00:00Z",
);

/** Für Filter reicht auch ein Datum ohne Uhrzeit. */
export const dayOrInstantSchema = toDate(/^\d{4}-\d{2}-\d{2}(T\S+)?$/, "Datum bitte im ISO-Format angeben, z.B. 2027-01-13");

/** Angaben zu einer Buchung, gleich für Buchungsseite und REST-API */
export const bookingFields = {
  start: instantSchema,
  name: nameSchema,
  email: emailSchema,
  timeZone: timeZoneSchema.default("Europe/Berlin"),
  guests: guestsSchema,
  notes: z.string().trim().max(2000).optional(),
  answers: answersSchema,
};

const FIELD_LABEL: Record<string, string> = { name: "Name", email: "E-Mail", guests: "Eingeladene Personen", timeZone: "Zeitzone", start: "Zeit", notes: "Nachricht", answers: "Fragen" };

/** Kurze Meldung für Menschen aus einer fehlgeschlagenen Prüfung, z.B. "Bitte Eingaben prüfen: E-Mail" */
export function issueMessage(error: z.ZodError) {
  const own = error.issues.find((i) => i.code === "custom");
  if (own) return own.message;
  const fields = [...new Set(error.issues.map((i) => FIELD_LABEL[String(i.path[0])]).filter(Boolean))];
  return fields.length ? `Bitte Eingaben prüfen: ${fields.join(", ")}` : "Bitte Eingaben prüfen";
}
