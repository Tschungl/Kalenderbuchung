/** Arten von Fragen an den Kunden. Ohne Abhängigkeiten, damit Formulare im Browser sie nutzen können. */
export const QUESTION_KINDS = {
  text: "Kurze Antwort",
  long: "Lange Antwort",
  phone: "Telefonnummer",
  select: "Auswahl, eine Antwort",
  multi: "Auswahl, mehrere Antworten",
  checkbox: "Häkchen, z.B. Zustimmung",
  participant: "Weitere Person einladen",
} as const;

export type QuestionKind = keyof typeof QUESTION_KINDS;

export const MAX_QUESTIONS = 10;
export const MAX_OPTIONS = 20;

/** Fragen, bei denen der Kunde aus vorgegebenen Möglichkeiten wählt */
export const hasOptions = (kind: QuestionKind) => kind === "select" || kind === "multi";
