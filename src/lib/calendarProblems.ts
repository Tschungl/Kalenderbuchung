/**
 * Warum ein Kalender nicht gelesen werden kann, obwohl gerade nichts gestört ist:
 * - access:   Die Erlaubnis ist abgelaufen, entzogen oder wurde nie erteilt. Das Konto muss neu verbunden werden.
 * - calendar: Ein ausgewählter Kalender ist gelöscht oder nicht mehr freigegeben.
 */
export type ProblemKind = "access" | "calendar";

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

const TEXT: Record<ProblemKind, string> = {
  access: "Die App darf diesen Kalender nicht lesen. Verbinde das Konto neu und erlaube dabei den Zugriff auf den Kalender.",
  calendar: "Mindestens ein ausgewählter Kalender ist nicht mehr da. Prüfe die Auswahl und speichere sie neu.",
};

export const problemText = (problem: string) => TEXT[problem as ProblemKind] ?? TEXT.access;
