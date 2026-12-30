/**
 * Was sich an einem Meeting-Typ buchen lässt: wie lang, an welchen Tagen und Uhrzeiten und in welchem Zeitraum.
 * Reine Funktionen, auch für das Formular im Browser.
 */
import { DEFAULT_WEEKLY, type WeeklyHours } from "@/lib/availability";
import { addDays } from "@/lib/calendarGrid";
import { instantInZone } from "@/lib/zone";

/** Dauer eines Termins in Minuten */
export const minutesOf = (booking: { startTime: Date; endTime: Date }) => Math.round((booking.endTime.getTime() - booking.startTime.getTime()) / 60_000);

/** So viele Längen stehen höchstens zur Auswahl */
export const MAX_DURATIONS = 8;
/** So weit im Voraus darf ein fester Zeitraum enden */
export const MAX_PERIOD_DAYS = 730;

type Lengths = { durationMin: number; moreDurations: number[] };

/** Längen, unter denen Kunden wählen, aufsteigend. Bei den meisten Meeting-Typen nur eine. */
export const durationsOf = ({ durationMin, moreDurations }: Lengths) => [...new Set([durationMin, ...moreDurations])].sort((a, b) => a - b);

/** Derselbe Meeting-Typ mit der gewählten Länge. Ohne Angabe gilt die übliche. null = diese Länge gibt es nicht (mehr). */
export function withDuration<T extends Lengths>(et: T, durationMin?: number | null): T | null {
  if (!durationMin || durationMin === et.durationMin) return et;
  const all = durationsOf(et);
  return all.includes(durationMin) ? { ...et, durationMin, moreDurations: all } : null;
}

/** Länge aus der Adresse einer Buchungsseite, z.B. ?duration=60. Was nicht zur Wahl steht, zählt nicht. */
export const withDurationFrom = <T extends Lengths>(et: T, query: { duration?: string | string[] }): T => withDuration(et, Number([query.duration].flat()[0])) ?? et;

/** Kurze Angabe für kleine Felder, z.B. „30“ oder „15–60“ */
export function durationRange(et: Lengths) {
  const all = durationsOf(et);
  return all.length > 1 ? `${all[0]}–${all[all.length - 1]}` : String(all[0]);
}

/** Eigene buchbare Zeiten eines Meeting-Typs. Ausgeschaltet bleiben sie gespeichert, damit sie nicht verloren gehen. */
export type OwnHours = {
  enabled: boolean;
  /** Auch dann, wenn die Gastgeber sonst nicht arbeiten. Urlaub, Feiertage und belegte Zeiten zählen weiter. */
  beyond: boolean;
  weekly: WeeklyHours;
};

export const DEFAULT_HOURS: OwnHours = { enabled: false, beyond: false, weekly: DEFAULT_WEEKLY };

/** Gespeicherte Zeiten. Geprüft sind sie seit dem Speichern, siehe `checkWeekly`. */
export const readHours = (value: unknown): OwnHours => (value ? (value as OwnHours) : DEFAULT_HOURS);

type Period = { bookableFrom: string | null; bookableUntil: string | null };

/** Fester Zeitraum als Zeitpunkte, das Ende ausgeschlossen. null = laufend buchbar */
export function periodOf({ bookableFrom, bookableUntil }: Period, timeZone: string): { from: number; until: number } | null {
  if (!bookableFrom || !bookableUntil) return null;
  return { from: instantInZone(bookableFrom, "00:00", timeZone), until: instantInZone(addDays(bookableUntil, 1), "00:00", timeZone) };
}
