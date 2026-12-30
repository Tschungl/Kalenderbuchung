import type { Language } from "@prisma/client";
import { UserError } from "@/lib/formAction";
import type { Locale } from "./voice";

/** Fehlermeldungen, die Kunden sehen können. Ohne Anrede, deshalb gibt es sie nur einmal pro Sprache. */
const DE = {
  locale: "de-DE" as Locale,
  unexpected: "Das hat nicht geklappt. Bitte erneut versuchen.",
  tooManyRequests: "Das waren sehr viele Anfragen in kurzer Zeit. Bitte in ein paar Minuten noch einmal versuchen.",

  // Eingaben
  checkInput: (fields: string[]) => (fields.length ? `Bitte Eingaben prüfen: ${fields.join(", ")}` : "Bitte Eingaben prüfen"),
  fields: { name: "Name", email: "E-Mail", company: "Firma", guests: "Eingeladene Personen", timeZone: "Zeitzone", start: "Zeit", duration: "Dauer", notes: "Nachricht", answers: "Fragen" } as Record<string, string>,
  nameWithLink: "Bitte einen Namen ohne Internetadresse angeben",
  reasonTooLong: "Der Grund ist zu lang (höchstens 500 Zeichen).",
  messageMissing: "Bitte eine Nachricht eingeben (höchstens 1.000 Zeichen).",
  tooManyGuests: (max: number) => (max ? `Maximal ${max} weitere Gäste erlaubt.` : "Zu diesem Termin können keine weiteren Gäste eingeladen werden."),

  // Antworten auf eigene Fragen
  aboutQuestion: (question: string, problem: string) => `„${question}“: ${problem}`,
  unanswered: (questions: string[]) => `Bitte noch beantworten: ${questions.map((q) => `„${q}“`).join(", ")}`,
  onlyOneOf: (options: string[]) => `Bitte genau eine von diesen Möglichkeiten wählen: ${options.join(", ")}`,
  onlyFrom: (options: string[]) => `Bitte nur von diesen Möglichkeiten wählen: ${options.join(", ")}`,
  phoneIncomplete: "Bitte eine vollständige Telefonnummer angeben, z.B. +49 30 123456",
  tooLong: (max: number) => `Bitte höchstens ${max} Zeichen`,
  textExpected: "Bitte einen Text angeben",
  personExpected: "Bitte Name und E-Mail der Person angeben",

  // Buchen
  eventTypeGone: "Dieser Meeting-Typ ist nicht mehr buchbar.",
  durationGone: "Diese Dauer gibt es nicht mehr. Bitte die Seite neu laden.",
  hostGone: "Diese Person steht nicht mehr zur Wahl. Bitte die Seite neu laden.",
  questionsInChat: "Für diesen Termin bitte zuerst die Fragen im Chat beantworten.",
  taken: "Dieser Termin ist leider nicht mehr frei.",
  justTaken: "Dieser Termin wurde gerade vergeben.",
  notEnoughSeats: "So viele Plätze sind zu dieser Zeit nicht mehr frei. Bitte weniger Personen anmelden oder eine andere Zeit wählen.",
  tooManyOpen: (max: number) => (max === 1 ? "Mit dieser E-Mail-Adresse ist höchstens ein offener Termin möglich. Bitte zuerst den anderen absagen oder direkt beim Gastgeber melden." : `Mit dieser E-Mail-Adresse sind höchstens ${max} offene Termine möglich. Bitte zuerst einen davon absagen oder direkt beim Gastgeber melden.`),
  botCheckFailed: "Die Sicherheitsprüfung hat nicht geklappt. Bitte noch einmal versuchen. Hilft das nicht, bitte die Seite neu laden.",
  calendarFailed: "Der Termin konnte nicht im Kalender eingetragen werden. Bitte später erneut versuchen.",
  cancelledMeanwhile: "Dieser Termin wurde in diesem Moment abgesagt.",

  // Ändern
  bookingNotFound: "Buchung nicht gefunden.",
  bookingChanged: "Dieser Termin wurde inzwischen abgesagt oder verschoben.",
  bookingCancelled: "Dieser Termin wurde bereits abgesagt.",
  bookingStarted: "Dieser Termin hat schon begonnen und kann nicht mehr abgesagt werden.",
  bookingOver: "Vergangene Termine können nicht verschoben werden.",
  sameTime: "Das ist dieselbe Zeit.",
  invalidTime: "Diese Zeit ist ungültig. Bitte eine andere wählen.",
  tooLate: (deadline: string) => `Das war nur bis ${deadline} möglich. Bitte direkt beim Gastgeber melden.`,
  requestChanged: "Diese Anfrage wurde inzwischen beantwortet oder geändert.",
  requestPending: "Für diesen Termin ist schon eine neue Zeit angefragt.",
  timeOver: "Diese Zeit ist schon vorbei.",

  // Chat
  assistantOff: "Der KI-Assistent ist für diesen Termin nicht aktiv.",
  assistantDown: "Der KI-Assistent ist gerade nicht erreichbar. Bitte später noch einmal versuchen.",
  assistantLimit: "Heute sind keine weiteren Anfragen an den Assistenten möglich. Morgen geht es wieder.",
  stillAnswering: "Die letzte Nachricht wird noch beantwortet. Bitte einen Moment warten.",
  chatNotFound: "Dieses Gespräch gibt es nicht mehr.",
  chatClosed: "Dieses Gespräch ist abgeschlossen.",
  chatWaiting: "Der Gastgeber hat noch nicht geantwortet. Die Antwort kommt per E-Mail.",
  chatFull: "Die maximale Anzahl Nachrichten ist erreicht. Bitte direkt beim Gastgeber melden.",
};

export type ErrorTexts = typeof DE;
/** Wählt eine Meldung aus, unabhängig von der Sprache */
export type ErrorText = (tx: ErrorTexts) => string;

const EN: ErrorTexts = {
  locale: "en-GB",
  unexpected: "That didn’t work. Please try again.",
  tooManyRequests: "That was a lot of requests in a short time. Please try again in a few minutes.",

  checkInput: (fields) => (fields.length ? `Please check your details: ${fields.join(", ")}` : "Please check your details"),
  fields: { name: "Name", email: "Email", company: "Company", guests: "Invited people", timeZone: "Time zone", start: "Time", duration: "Duration", notes: "Message", answers: "Questions" },
  nameWithLink: "Please enter a name without a web address",
  reasonTooLong: "The reason is too long (500 characters at most).",
  messageMissing: "Please enter a message (1,000 characters at most).",
  tooManyGuests: (max) => (max ? `You can invite up to ${max} more ${max === 1 ? "person" : "people"}.` : "You can’t invite anyone else to this appointment."),

  aboutQuestion: (question, problem) => `“${question}”: ${problem}`,
  unanswered: (questions) => `Please also answer: ${questions.map((q) => `“${q}”`).join(", ")}`,
  onlyOneOf: (options) => `Please choose exactly one of these options: ${options.join(", ")}`,
  onlyFrom: (options) => `Please choose only from these options: ${options.join(", ")}`,
  phoneIncomplete: "Please enter a complete phone number, e.g. +44 20 7946 0000",
  tooLong: (max) => `${max} characters at most, please`,
  textExpected: "Please enter a text",
  personExpected: "Please enter the person’s name and email",

  eventTypeGone: "This appointment can no longer be booked.",
  durationGone: "This duration is no longer available. Please reload the page.",
  hostGone: "This person can no longer be chosen. Please reload the page.",
  questionsInChat: "Please answer the questions in the chat first.",
  taken: "Unfortunately, this time is no longer available.",
  justTaken: "This time has just been taken.",
  notEnoughSeats: "There are not enough places left at this time. Please register fewer people or choose another time.",
  tooManyOpen: (max) => (max === 1 ? "Only one upcoming appointment is possible with this email address. Please cancel the other one first or contact the host directly." : `Up to ${max} upcoming appointments are possible with this email address. Please cancel one of them first or contact the host directly.`),
  botCheckFailed: "The security check didn’t work. Please try again. If that doesn’t help, please reload the page.",
  calendarFailed: "The appointment could not be added to the calendar. Please try again later.",
  cancelledMeanwhile: "This appointment was cancelled just now.",

  bookingNotFound: "Appointment not found.",
  bookingChanged: "This appointment has been cancelled or moved in the meantime.",
  bookingCancelled: "This appointment has already been cancelled.",
  bookingStarted: "This appointment has already started and can no longer be cancelled.",
  bookingOver: "Past appointments can’t be moved.",
  sameTime: "That is the same time.",
  invalidTime: "This time is not valid. Please choose another one.",
  tooLate: (deadline) => `This was only possible until ${deadline}. Please contact the host directly.`,
  requestChanged: "This request has been answered or changed in the meantime.",
  requestPending: "A new time has already been requested for this appointment.",
  timeOver: "This time has already passed.",

  assistantOff: "The AI assistant is not available for this appointment.",
  assistantDown: "The AI assistant can’t be reached at the moment. Please try again later.",
  assistantLimit: "No more requests to the assistant are possible today. Please come back tomorrow.",
  stillAnswering: "Your last message is still being answered. Please wait a moment.",
  chatNotFound: "This conversation no longer exists.",
  chatClosed: "This conversation is closed.",
  chatWaiting: "The host has not replied yet. The answer will arrive by email.",
  chatFull: "The maximum number of messages has been reached. Please contact the host directly.",
};

const TEXTS: Record<Language, ErrorTexts> = { DE, EN };

export const errorTexts = (language: Language) => TEXTS[language];

/** Fehler, den Kunden in ihrer Sprache lesen. `message` ist die deutsche Fassung, `both` enthält beide. */
export class CustomerError extends UserError {
  constructor(
    readonly text: ErrorText,
    readonly status = 400,
  ) {
    super(text(DE), text(EN));
  }
}
