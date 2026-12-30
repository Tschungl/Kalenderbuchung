import { z } from "zod";
import { QUESTION_KINDS, type QuestionKind } from "@/lib/questionKinds";
import { bookingFields, dayOrInstantSchema, durationSchema, emailSchema, instantSchema } from "@/lib/validation";

/**
 * Was die REST-API annimmt und liefert, mit Erklärung zu jedem Feld. Die Routen prüfen damit ihre Anfragen, und daraus
 * entstehen die Beschreibung für Programme (/api/v1/openapi.json) und die Anleitung im Dashboard (siehe apiDocs.ts).
 */

const instant = (text: string) => z.string().meta({ description: text, format: "date-time" });
const id = z.string().min(1).max(100);

// Anfragen

export const SlotsQuery = z.object({
  eventTypeId: id.describe("Kennung des Meeting-Typs"),
  from: dayOrInstantSchema.describe("Ab wann, als Tag oder Zeitpunkt"),
  to: dayOrInstantSchema.describe("Bis wann, höchstens sechs Wochen später"),
  durationMin: z.coerce.number().pipe(durationSchema).optional().describe("Eine andere wählbare Länge in Minuten, sonst die übliche"),
  hostId: id.optional().describe("Nur Zeiten dieser Person, wenn sonst reihum jemand dran ist (`mode` ist `ROUND_ROBIN`)"),
});

export const BookingsQuery = z.object({
  from: dayOrInstantSchema.optional().describe("Beginnt frühestens dann, als Tag oder Zeitpunkt"),
  to: dayOrInstantSchema.optional().describe("Beginnt vorher"),
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "DECLINED"]).optional().describe("Nur Buchungen mit diesem Stand"),
  eventTypeId: id.optional().describe("Nur Buchungen dieses Meeting-Typs"),
  hostId: id.optional().describe("Nur Buchungen, die diese Person hat"),
  email: emailSchema.optional().describe("Nur Buchungen, an denen diese E-Mail-Adresse beteiligt ist"),
  limit: z.coerce.number().int().min(1).max(100).default(50).describe("So viele auf einmal, höchstens 100"),
  cursor: z.string().max(200).optional().describe("`nextCursor` aus der vorigen Antwort, für die nächsten Buchungen"),
});

export const CreateBody = z.object({
  eventTypeId: id.describe("Kennung des Meeting-Typs"),
  start: instantSchema.meta({ description: "Beginn, eine der freien Zeiten", format: "date-time" }),
  name: bookingFields.name.describe("Name des Kunden"),
  email: bookingFields.email.describe("An diese Adresse gehen Bestätigung und Erinnerungen"),
  company: bookingFields.company.describe("Firma des Kunden"),
  durationMin: durationSchema.optional().describe("Eine andere wählbare Länge in Minuten, sonst die übliche"),
  hostId: id.optional().describe("Bei dieser Person, wenn sonst reihum jemand dran ist (`mode` ist `ROUND_ROBIN`)"),
  timeZone: bookingFields.timeZone.describe("Zeitzone des Kunden, in ihr stehen die Zeiten in seinen Mails"),
  language: z.enum(["de", "en"]).optional().describe("Sprache der Mails an den Kunden, sonst die des Meeting-Typs"),
  notes: bookingFields.notes.describe("Nachricht an den Gastgeber"),
  guests: bookingFields.guests.describe("Wer noch eingeladen wird, als Adressen oder mit Namen"),
  answers: bookingFields.answers.describe('Antworten auf eigene Fragen, je Kennung der Frage, zum Beispiel `{ "tel": "030 123456", "zustimmung": true }`. Fehlt eine nötige Antwort, nennt der Fehler die Frage'),
  followUpAllowed: bookingFields.followUpAllowed.describe("Der Kunde ist mit einer Nachricht nach dem Termin einverstanden"),
});

export const CancelQuery = z.object({ reason: z.string().optional().describe("Steht in den Mails, höchstens 500 Zeichen") });
export const DeclineBody = z.object({ reason: z.string().max(500).optional().describe("Steht in der Mail an den Kunden") });
export const RescheduleBody = z.object({ start: instantSchema.meta({ description: "Neuer Beginn", format: "date-time" }) });
export const ReassignBody = z.object({
  hostId: id.describe("Wer übernimmt"),
  note: z.string().trim().max(500).optional().describe("Nachricht, die nur diese Person liest"),
});
export const NoShowBody = z.object({ noShow: z.boolean().default(true).describe("`false` nimmt den Vermerk zurück") });

// Antworten

export const EventTypeShape = z.object({
  id: z.string(),
  slug: z.string().describe("Letzter Teil der Adresse der Buchungsseite"),
  title: z.string(),
  description: z.string().nullable(),
  durationMin: z.int().describe("Übliche Länge in Minuten"),
  durations: z.array(z.int()).describe("Alle Längen, unter denen Kunden wählen können"),
  bookableFrom: z.string().nullable().describe("Erster Tag eines festen Zeitraums, `null` = laufend buchbar"),
  bookableUntil: z.string().nullable().describe("Letzter Tag des Zeitraums"),
  mode: z.enum(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"]).describe("Eine Person, alle zusammen oder reihum eine aus dem Team"),
  locationType: z.enum(["GOOGLE_MEET", "MS_TEAMS", "ZOOM", "PHONE", "IN_PERSON", "CUSTOM_LINK"]),
  active: z.boolean().describe("Lässt sich gerade buchen"),
  listed: z.boolean().describe("Steht auf der Übersicht der Buchungsseite"),
  requiresConfirmation: z.boolean().describe("Buchungen sind zuerst Anfragen, die jemand bestätigen muss"),
  hostChoice: z.boolean().describe("Kunden suchen sich auf der Buchungsseite aus, bei wem der Termin ist"),
  seats: z.int().describe("Plätze pro Termin. Ab zwei ist es ein Gruppentermin, den mehrere Kunden buchen"),
  language: z.enum(["de", "en"]).nullable().describe("`null` = wie im Browser des Kunden"),
  questions: z
    .array(
      z.object({
        id: z.string().describe("Unter dieser Kennung steht die Antwort in `answers`"),
        text: z.string(),
        kind: z.enum(Object.keys(QUESTION_KINDS) as [QuestionKind, ...QuestionKind[]]),
        required: z.boolean(),
        options: z.array(z.string()).describe("Was zur Auswahl steht"),
      }),
    )
    .describe("Eigene Fragen an den Kunden"),
  bookingUrl: z.string().describe("Pfad der Buchungsseite"),
  hosts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        required: z.boolean(),
        weight: z.int().describe("Anteil an den Terminen, wenn sie reihum verteilt werden"),
      }),
    )
    .describe("Wer diese Termine annimmt"),
});

export const SlotShape = z.object({
  start: instant("Beginn"),
  end: instant("Ende"),
  seatsLeft: z.int().optional().describe("Freie Plätze, nur bei Gruppenterminen"),
});

export const BookingShape = z.object({
  id: z.string(),
  eventTypeId: z.string(),
  hostId: z.string().describe("Wer den Termin hat"),
  hostWished: z.boolean().describe("Der Kunde hat sich diese Person ausgesucht"),
  start: instant("Beginn"),
  end: instant("Ende"),
  status: z.enum(["CONFIRMED", "PENDING", "CANCELLED", "DECLINED"]).describe("`PENDING` ist eine Anfrage, die noch jemand bestätigen muss, `DECLINED` eine ohne Zusage"),
  meetingUrl: z.string().nullable().describe("Link zur Videokonferenz"),
  notes: z.string().nullable().describe("Nachricht des Kunden"),
  language: z.enum(["de", "en"]).describe("Sprache, in der gebucht wurde"),
  intakeAnswers: z.array(z.object({ questionId: z.string(), question: z.string(), answer: z.string() })).optional().describe("Antworten auf eigene Fragen"),
  attendees: z
    .array(
      z.object({
        name: z.string(),
        email: z.string().nullable().describe("`null` nur, wenn das Team den Termin für jemanden ohne Adresse eingetragen hat"),
        company: z.string().nullable().describe("Firma des Kunden, falls angegeben. Bei Gästen immer `null`"),
        phone: z.string().nullable(),
        isGuest: z.boolean().describe("Vom Kunden mit eingeladen"),
      }),
    )
    .describe("Der Kunde und seine Gäste"),
  rescheduledFromId: z.string().nullable().describe("Die Buchung, die diese beim Verschieben ersetzt hat"),
  groupId: z.string().nullable().describe("Bei allen gleich, die zum selben Gruppentermin kommen"),
  seriesId: z.string().nullable().describe("Bei allen gleich, die zusammen als Serie eingetragen wurden"),
  cancelReason: z.string().nullable(),
  closedBy: z.enum(["HOST", "CUSTOMER", "TIMEOUT"]).nullable().describe("Durch wen die Buchung weggefallen ist, `TIMEOUT` = Anfrage nicht rechtzeitig beantwortet"),
  followUpAllowed: z.boolean().describe("Der Kunde ist mit einer Nachricht nach dem Termin einverstanden"),
  noShow: z.boolean().describe("Der Kunde ist nicht erschienen"),
});

export const CandidateShape = z.object({
  id: z.string().describe("Für `hostId` beim Übergeben"),
  name: z.string(),
  able: z.boolean().describe("Kann übernehmen"),
  free: z.boolean().describe("Hat Zeit, und das innerhalb der eigenen Verfügbarkeit"),
  usual: z.boolean().describe("Nimmt solche Termine sonst auch an"),
  note: z.string().describe("Kurz begründet"),
});

// Webhooks

const FromEventType = z.object({ eventTypeSlug: z.string() });
export const HookBookingShape = BookingShape.extend(FromEventType.shape);
export const ReassignedShape = HookBookingShape.extend({ previousHostId: z.string().describe("Wer den Termin vorher hatte") });
export const MovedShape = z.object({
  from: z.object({ id: z.string(), start: instant("Bisheriger Beginn") }),
  to: z.object({ id: z.string(), start: instant("Neuer Beginn") }),
});
export const ApprovalShape = z.object({
  eventTypeId: z.string(),
  start: instant("Gewünschter Beginn, bei mehreren Vorschlägen der früheste"),
  starts: z.array(instant("Vorgeschlagener Beginn")).describe("Alle Zeiten, unter denen der Gastgeber wählen kann"),
  reason: z.string().describe("Warum der Kunde diese Zeit braucht"),
  customer: z.object({ name: z.string(), email: z.string(), company: z.string().nullable() }),
});
