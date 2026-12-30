import type { CalendarProvider } from "@/lib/calendarAccounts";

/**
 * Warum die App mit einem Kalender nicht arbeiten kann, obwohl gerade nichts gestört ist:
 * - access:   Die Erlaubnis ist abgelaufen, entzogen oder wurde nie erteilt. Das Konto muss neu verbunden werden.
 * - write:    Lesen darf die App, aber nichts eintragen. Jede Buchung würde scheitern.
 * - calendar: Ein ausgewählter Kalender ist gelöscht oder nicht mehr freigegeben.
 */
export type ProblemKind = "access" | "write" | "calendar";

/** Fehler, den nur die Person selbst beheben kann. Kurze Störungen bei Google oder Outlook gehören nicht dazu. */
export class CalendarProblem extends Error {
  constructor(
    readonly kind: ProblemKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** Ohne Antwort oder bei einer Störung (5xx) ist offen, ob eine Änderung angekommen ist. Eine Ablehnung ist dagegen eindeutig. */
export function inDoubt(err: unknown) {
  const { status } = (err ?? {}) as { status?: number };
  return !(err instanceof CalendarProblem) && !(status && status < 500);
}

const RECONNECT: Record<CalendarProvider, string> = {
  google: "Verbinde das Konto neu und setze bei Google alle Häkchen zum Kalender.",
  microsoft: "Verbinde das Konto neu und erlaube dabei den Zugriff auf den Kalender.",
};

/** Was los ist und was die Person tun kann */
export function problemText(problem: string, provider: CalendarProvider) {
  if (problem === "calendar") return "Mindestens ein ausgewählter Kalender ist nicht mehr da. Prüfe die Auswahl und speichere sie neu.";
  if (problem === "write") return `Die App darf in den Kalender für neue Termine nichts eintragen. ${RECONNECT[provider]} Gehört er jemand anderem, wähle dafür einen eigenen.`;
  return `Die App darf diesen Kalender nicht lesen. ${RECONNECT[provider]}`;
}
