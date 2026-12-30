import { both, type Both } from "@/lib/texts/team";

/** Aufbewahrungsfristen für Kundendaten in Monaten nach dem Termin, zur Auswahl in den Einstellungen */
export const RETENTION_MONTHS: Record<number, Both> = {
  3: both("Nach 3 Monaten", "After 3 months"),
  6: both("Nach 6 Monaten", "After 6 months"),
  12: both("Nach 1 Jahr", "After 1 year"),
  24: both("Nach 2 Jahren", "After 2 years"),
  36: both("Nach 3 Jahren", "After 3 years"),
  72: both("Nach 6 Jahren", "After 6 years"),
  120: both("Nach 10 Jahren", "After 10 years"),
};
