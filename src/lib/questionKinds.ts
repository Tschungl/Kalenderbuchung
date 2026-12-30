import { both } from "@/lib/texts/team";

/** Arten von Fragen an den Kunden. Ohne Abhängigkeiten, damit Formulare im Browser sie nutzen können. */
export const QUESTION_KINDS = {
  text: both("Kurze Antwort", "Short answer"),
  long: both("Lange Antwort", "Long answer"),
  phone: both("Telefonnummer", "Phone number"),
  select: both("Auswahl, eine Antwort", "Choice, one answer"),
  multi: both("Auswahl, mehrere Antworten", "Choice, several answers"),
  checkbox: both("Häkchen, z.B. Zustimmung", "Checkbox, e.g. consent"),
  participant: both("Weitere Person einladen", "Invite another person"),
} as const;

export type QuestionKind = keyof typeof QUESTION_KINDS;

export const MAX_QUESTIONS = 10;
export const MAX_OPTIONS = 20;

/** Fragen, bei denen der Kunde aus vorgegebenen Möglichkeiten wählt */
export const hasOptions = (kind: QuestionKind) => kind === "select" || kind === "multi";
