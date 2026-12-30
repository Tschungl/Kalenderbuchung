/**
 * Nachricht an den Kunden nach dem Termin, je Meeting-Typ. Ausgeschaltet bleibt sie gespeichert, damit der Text
 * nicht verloren geht. Reine Angaben, auch für das Formular im Browser; verschickt wird sie in src/lib/reminders.ts.
 */
export type FollowUp = {
  enabled: boolean;
  /** So viele Minuten nach dem Ende */
  afterMin: number;
  subject: string;
  text: string;
  /** Knopf unter dem Text. Beides leer = keiner */
  linkLabel: string;
  linkUrl: string;
  /** Nur an Kunden, die das beim Buchen angekreuzt haben. Für Werbung, auch für die Bitte um eine Bewertung, ist das Pflicht (§ 7 UWG). */
  askFirst: boolean;
};

export const FOLLOW_UP_DELAYS = [
  { afterMin: 60, label: "Eine Stunde nach dem Termin" },
  { afterMin: 180, label: "3 Stunden nach dem Termin" },
  { afterMin: 1440, label: "Am nächsten Tag" },
  { afterMin: 4320, label: "Nach 3 Tagen" },
  { afterMin: 10_080, label: "Nach einer Woche" },
];

export const NO_FOLLOW_UP: FollowUp = { enabled: false, afterMin: 1440, subject: "", text: "", linkLabel: "", linkUrl: "", askFirst: true };

/** Gespeicherte Nachricht. Geprüft ist sie seit dem Speichern, siehe src/lib/eventTypeForm.ts. */
export const readFollowUp = (value: unknown): FollowUp => (value ? (value as FollowUp) : NO_FOLLOW_UP);

/** Fragt das Buchungsformular, ob eine Nachricht nach dem Termin erwünscht ist? */
export function asksFollowUp(value: unknown) {
  const { enabled, askFirst } = readFollowUp(value);
  return enabled && askFirst;
}
