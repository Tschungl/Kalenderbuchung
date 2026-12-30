import { z } from "zod";
import { QUESTION_KINDS, type QuestionKind } from "@/lib/questionKinds";
import { bookingFields, dayOrInstantSchema, durationSchema, emailSchema, instantSchema } from "@/lib/validation";

/**
 * Was die REST-API annimmt und liefert, mit Erklärung zu jedem Feld. Die Routen prüfen damit ihre Anfragen, und daraus
 * entstehen die Beschreibung für Programme (/api/v1/openapi.json) und die Anleitung im Dashboard (siehe apiDocs.ts).
 */

const ENGLISH = new Map<string, string>();
/** Erklärung zu einem Feld. Zod kennt nur einen Text, die englische Fassung holt `inEnglish` beim Ausgeben. */
export const said = (de: string, en: string) => {
  ENGLISH.set(de, en);
  return de;
};
export const inEnglish = (text: string) => ENGLISH.get(text) ?? text;

const instant = (text: string) => z.string().meta({ description: text, format: "date-time" });
const id = z.string().min(1).max(100);

// Anfragen

export const SlotsQuery = z.object({
  eventTypeId: id.describe(said("Kennung des Meeting-Typs", "ID of the meeting type")),
  from: dayOrInstantSchema.describe(said("Ab wann, als Tag oder Zeitpunkt", "Start of the period, as a day or point in time")),
  to: dayOrInstantSchema.describe(said("Bis wann, höchstens sechs Wochen später", "End of the period, at most six weeks later")),
  durationMin: z.coerce.number().pipe(durationSchema).optional().describe(said("Eine andere wählbare Länge in Minuten, sonst die übliche", "Another available length in minutes, otherwise the default")),
  hostId: id.optional().describe(said("Nur Zeiten dieser Person, wenn sonst reihum jemand dran ist (`mode` ist `ROUND_ROBIN`)", "Only times of this person, where people otherwise take turns (`mode` is `ROUND_ROBIN`)")),
});

export const BookingsQuery = z.object({
  from: dayOrInstantSchema.optional().describe(said("Beginnt frühestens dann, als Tag oder Zeitpunkt", "Starts at this day or time at the earliest")),
  to: dayOrInstantSchema.optional().describe(said("Beginnt vorher", "Starts before this")),
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "DECLINED"]).optional().describe(said("Nur Buchungen mit diesem Stand", "Only bookings with this status")),
  eventTypeId: id.optional().describe(said("Nur Buchungen dieses Meeting-Typs", "Only bookings of this meeting type")),
  hostId: id.optional().describe(said("Nur Buchungen, die diese Person hat", "Only bookings this person has")),
  email: emailSchema.optional().describe(said("Nur Buchungen, an denen diese E-Mail-Adresse beteiligt ist", "Only bookings involving this email address")),
  limit: z.coerce.number().int().min(1).max(100).default(50).describe(said("So viele auf einmal, höchstens 100", "How many at once, 100 at most")),
  cursor: z.string().max(200).optional().describe(said("`nextCursor` aus der vorigen Antwort, für die nächsten Buchungen", "`nextCursor` from the previous response, for the next bookings")),
});

export const CreateBody = z.object({
  eventTypeId: id.describe(said("Kennung des Meeting-Typs", "ID of the meeting type")),
  start: instantSchema.meta({ description: said("Beginn, eine der freien Zeiten", "Start, one of the free times"), format: "date-time" }),
  name: bookingFields.name.describe(said("Name des Kunden", "Name of the customer")),
  email: bookingFields.email.describe(said("An diese Adresse gehen Bestätigung und Erinnerungen", "The confirmation and reminders go to this address")),
  company: bookingFields.company.describe(said("Firma des Kunden", "The customer’s company")),
  durationMin: durationSchema.optional().describe(said("Eine andere wählbare Länge in Minuten, sonst die übliche", "Another available length in minutes, otherwise the default")),
  hostId: id.optional().describe(said("Bei dieser Person, wenn sonst reihum jemand dran ist (`mode` ist `ROUND_ROBIN`)", "With this person, where people otherwise take turns (`mode` is `ROUND_ROBIN`)")),
  timeZone: bookingFields.timeZone.describe(said("Zeitzone des Kunden, in ihr stehen die Zeiten in seinen Mails", "Time zone of the customer, used for the times in their emails")),
  language: z.enum(["de", "en"]).optional().describe(said("Sprache der Mails an den Kunden, sonst die des Meeting-Typs", "Language of the emails to the customer, otherwise that of the meeting type")),
  notes: bookingFields.notes.describe(said("Nachricht an den Gastgeber", "Message to the host")),
  guests: bookingFields.guests.describe(said("Wer noch eingeladen wird, als Adressen oder mit Namen", "Who else is invited, as addresses or with names")),
  answers: bookingFields.answers.describe(said('Antworten auf eigene Fragen, je Kennung der Frage, zum Beispiel `{ "tel": "030 123456", "zustimmung": true }`. Fehlt eine nötige Antwort, nennt der Fehler die Frage', "Answers to your own questions, by question ID, for example `{ \"tel\": \"030 123456\", \"zustimmung\": true }`. If a required answer is missing, the error names the question")),
  followUpAllowed: bookingFields.followUpAllowed.describe(said("Der Kunde ist mit einer Nachricht nach dem Termin einverstanden", "The customer agrees to a message after the appointment")),
});

export const CancelQuery = z.object({ reason: z.string().optional().describe(said("Steht in den Mails, höchstens 500 Zeichen", "Included in the emails, 500 characters at most")) });
export const DeclineBody = z.object({ reason: z.string().max(500).optional().describe(said("Steht in der Mail an den Kunden", "Included in the email to the customer")) });
export const RescheduleBody = z.object({ start: instantSchema.meta({ description: said("Neuer Beginn", "New start"), format: "date-time" }) });
export const ReassignBody = z.object({
  hostId: id.describe(said("Wer übernimmt", "Who takes over")),
  note: z.string().trim().max(500).optional().describe(said("Nachricht, die nur diese Person liest", "Message that only this person reads")),
});
export const NoShowBody = z.object({ noShow: z.boolean().default(true).describe(said("`false` nimmt den Vermerk zurück", "`false` removes the mark")) });

// Antworten

export const EventTypeShape = z.object({
  id: z.string(),
  slug: z.string().describe(said("Letzter Teil der Adresse der Buchungsseite", "Last part of the booking page address")),
  title: z.string(),
  description: z.string().nullable(),
  durationMin: z.int().describe(said("Übliche Länge in Minuten", "Default length in minutes")),
  durations: z.array(z.int()).describe(said("Alle Längen, unter denen Kunden wählen können", "All lengths customers can choose from")),
  bookableFrom: z.string().nullable().describe(said("Erster Tag eines festen Zeitraums, `null` = laufend buchbar", "First day of a fixed period, `null` = can be booked continuously")),
  bookableUntil: z.string().nullable().describe(said("Letzter Tag des Zeitraums", "Last day of the period")),
  mode: z.enum(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"]).describe(said("Eine Person, alle zusammen oder reihum eine aus dem Team", "One person, everyone together or one team member in turn")),
  locationType: z.enum(["GOOGLE_MEET", "MS_TEAMS", "ZOOM", "PHONE", "IN_PERSON", "CUSTOM_LINK"]),
  active: z.boolean().describe(said("Lässt sich gerade buchen", "Can currently be booked")),
  listed: z.boolean().describe(said("Steht auf der Übersicht der Buchungsseite", "Listed on the booking page overview")),
  requiresConfirmation: z.boolean().describe(said("Buchungen sind zuerst Anfragen, die jemand bestätigen muss", "Bookings start as requests that someone has to confirm")),
  hostChoice: z.boolean().describe(said("Kunden suchen sich auf der Buchungsseite aus, bei wem der Termin ist", "Customers choose on the booking page who the appointment is with")),
  seats: z.int().describe(said("Plätze pro Termin. Ab zwei ist es ein Gruppentermin, den mehrere Kunden buchen", "Places per appointment. From two, it is a group appointment that several customers book")),
  language: z.enum(["de", "en"]).nullable().describe(said("`null` = wie im Browser des Kunden", "`null` = as in the customer’s browser")),
  questions: z
    .array(
      z.object({
        id: z.string().describe(said("Unter dieser Kennung steht die Antwort in `answers`", "The answer appears under this ID in `answers`")),
        text: z.string(),
        kind: z.enum(Object.keys(QUESTION_KINDS) as [QuestionKind, ...QuestionKind[]]),
        required: z.boolean(),
        options: z.array(z.string()).describe(said("Was zur Auswahl steht", "The options to choose from")),
      }),
    )
    .describe(said("Eigene Fragen an den Kunden", "Your own questions to the customer")),
  bookingUrl: z.string().describe(said("Pfad der Buchungsseite", "Path of the booking page")),
  hosts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        email: z.string().nullable(),
        required: z.boolean(),
        weight: z.int().describe(said("Anteil an den Terminen, wenn sie reihum verteilt werden", "Share of the appointments when people take turns")),
      }),
    )
    .describe(said("Wer diese Termine annimmt", "Who takes these appointments")),
});

export const SlotShape = z.object({
  start: instant(said("Beginn", "Start")),
  end: instant(said("Ende", "End")),
  seatsLeft: z.int().optional().describe(said("Freie Plätze, nur bei Gruppenterminen", "Free places, only for group appointments")),
});

export const BookingShape = z.object({
  id: z.string(),
  eventTypeId: z.string(),
  hostId: z.string().describe(said("Wer den Termin hat", "Who has the appointment")),
  hostWished: z.boolean().describe(said("Der Kunde hat sich diese Person ausgesucht", "The customer chose this person")),
  start: instant(said("Beginn", "Start")),
  end: instant(said("Ende", "End")),
  status: z.enum(["CONFIRMED", "PENDING", "CANCELLED", "DECLINED"]).describe(said("`PENDING` ist eine Anfrage, die noch jemand bestätigen muss, `DECLINED` eine ohne Zusage", "`PENDING` is a request someone still has to confirm, `DECLINED` one that was not accepted")),
  meetingUrl: z.string().nullable().describe(said("Link zur Videokonferenz", "Link to the video call")),
  notes: z.string().nullable().describe(said("Nachricht des Kunden", "Message from the customer")),
  language: z.enum(["de", "en"]).describe(said("Sprache, in der gebucht wurde", "Language used for booking")),
  intakeAnswers: z.array(z.object({ questionId: z.string(), question: z.string(), answer: z.string() })).optional().describe(said("Antworten auf eigene Fragen", "Answers to your own questions")),
  attendees: z
    .array(
      z.object({
        name: z.string(),
        email: z.string().nullable().describe(said("`null` nur, wenn das Team den Termin für jemanden ohne Adresse eingetragen hat", "`null` only if the team added the appointment for someone without an address")),
        company: z.string().nullable().describe(said("Firma des Kunden, falls angegeben. Bei Gästen immer `null`", "The customer’s company, if given. Always `null` for guests")),
        phone: z.string().nullable(),
        isGuest: z.boolean().describe(said("Vom Kunden mit eingeladen", "Invited by the customer")),
      }),
    )
    .describe(said("Der Kunde und seine Gäste", "The customer and their guests")),
  rescheduledFromId: z.string().nullable().describe(said("Die Buchung, die diese beim Verschieben ersetzt hat", "The booking this one replaced when it was rescheduled")),
  groupId: z.string().nullable().describe(said("Bei allen gleich, die zum selben Gruppentermin kommen", "The same for everyone coming to the same group appointment")),
  seriesId: z.string().nullable().describe(said("Bei allen gleich, die zusammen als Serie eingetragen wurden", "The same for all that were added together as a series")),
  cancelReason: z.string().nullable(),
  closedBy: z.enum(["HOST", "CUSTOMER", "TIMEOUT"]).nullable().describe(said("Durch wen die Buchung weggefallen ist, `TIMEOUT` = Anfrage nicht rechtzeitig beantwortet", "Who ended the booking, `TIMEOUT` = request not answered in time")),
  followUpAllowed: z.boolean().describe(said("Der Kunde ist mit einer Nachricht nach dem Termin einverstanden", "The customer agrees to a message after the appointment")),
  noShow: z.boolean().describe(said("Der Kunde ist nicht erschienen", "The customer did not show up")),
});

export const CandidateShape = z.object({
  id: z.string().describe(said("Für `hostId` beim Übergeben", "For `hostId` when handing over")),
  name: z.string(),
  able: z.boolean().describe(said("Kann übernehmen", "Can take over")),
  free: z.boolean().describe(said("Hat Zeit, und das innerhalb der eigenen Verfügbarkeit", "Is free, within their own availability")),
  usual: z.boolean().describe(said("Nimmt solche Termine sonst auch an", "Usually takes these appointments too")),
  note: z.string().describe(said("Kurz begründet", "Short explanation")),
});

// Webhooks

const FromEventType = z.object({ eventTypeSlug: z.string() });
export const HookBookingShape = BookingShape.extend(FromEventType.shape);
export const ReassignedShape = HookBookingShape.extend({ previousHostId: z.string().describe(said("Wer den Termin vorher hatte", "Who had the appointment before")) });
export const MovedShape = z.object({
  from: z.object({ id: z.string(), start: instant(said("Bisheriger Beginn", "Previous start")) }),
  to: z.object({ id: z.string(), start: instant(said("Neuer Beginn", "New start")) }),
});
export const ApprovalShape = z.object({
  eventTypeId: z.string(),
  start: instant(said("Gewünschter Beginn, bei mehreren Vorschlägen der früheste", "Requested start; the earliest one if several were suggested")),
  starts: z.array(instant(said("Vorgeschlagener Beginn", "Suggested start"))).describe(said("Alle Zeiten, unter denen der Gastgeber wählen kann", "All times the host can choose from")),
  reason: z.string().describe(said("Warum der Kunde diese Zeit braucht", "Why the customer needs this time")),
  customer: z.object({ name: z.string(), email: z.string(), company: z.string().nullable() }),
});
