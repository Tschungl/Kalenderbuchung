import type { CalendarProvider } from "@/lib/calendarAccounts";
import { both, type Both } from "@/lib/texts/team";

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

const RECONNECT: Record<CalendarProvider, Both> = {
  google: both("Verbinde das Konto neu und setze bei Google alle Häkchen zum Kalender.", "Reconnect the account and tick all the calendar boxes at Google."),
  microsoft: both("Verbinde das Konto neu und erlaube dabei den Zugriff auf den Kalender.", "Reconnect the account and allow access to the calendar."),
};

/** Was los ist und was die Person tun kann */
export function problemText(problem: string, provider: CalendarProvider): Both {
  const reconnect = RECONNECT[provider];
  if (problem === "calendar") return both("Mindestens ein ausgewählter Kalender ist nicht mehr da. Prüfe die Auswahl und speichere sie neu.", "At least one selected calendar no longer exists. Check your selection and save it again.");
  if (problem === "write") return both(`Die App darf in den Kalender für neue Termine nichts eintragen. ${reconnect.de} Gehört er jemand anderem, wähle dafür einen eigenen.`, `The app is not allowed to add anything to the calendar for new appointments. ${reconnect.en} If it belongs to someone else, choose one of your own instead.`);
  return both(`Die App darf diesen Kalender nicht lesen. ${reconnect.de}`, `The app is not allowed to read this calendar. ${reconnect.en}`);
}
