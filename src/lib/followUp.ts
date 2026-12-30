import { both } from "@/lib/texts/team";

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
  { afterMin: 60, label: both("Eine Stunde nach dem Termin", "One hour after the appointment") },
  { afterMin: 180, label: both("3 Stunden nach dem Termin", "3 hours after the appointment") },
  { afterMin: 1440, label: both("Am nächsten Tag", "The next day") },
  { afterMin: 4320, label: both("Nach 3 Tagen", "After 3 days") },
  { afterMin: 10_080, label: both("Nach einer Woche", "After one week") },
];

export const NO_FOLLOW_UP: FollowUp = { enabled: false, afterMin: 1440, subject: "", text: "", linkLabel: "", linkUrl: "", askFirst: true };

/** Gespeicherte Nachricht. Geprüft ist sie seit dem Speichern, siehe src/lib/eventTypeForm.ts. */
export const readFollowUp = (value: unknown): FollowUp => (value ? (value as FollowUp) : NO_FOLLOW_UP);

/** Fragt das Buchungsformular, ob eine Nachricht nach dem Termin erwünscht ist? */
export function asksFollowUp(value: unknown) {
  const { enabled, askFirst } = readFollowUp(value);
  return enabled && askFirst;
}
