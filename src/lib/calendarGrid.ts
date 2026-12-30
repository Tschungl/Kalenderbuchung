/** Reine Datumsfunktionen für den Monatskalender. Tage sind "YYYY-MM-DD", Monate "YYYY-MM". */
import { dateFormat } from "@/lib/format";
import type { Locale } from "@/lib/texts/voice";
import { dayInZone } from "@/lib/zone";

const DAY_MS = 86_400_000;
const utcNoon = (day: string) => new Date(`${day}T12:00:00Z`);

export const monthOf = (day: string) => day.slice(0, 7);

/** Gibt es diesen Kalendertag? */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = utcNoon(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function addDays(day: string, count: number): string {
  const d = utcNoon(day);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

/** "1" = Montag bis "7" = Sonntag */
export const isoWeekday = (day: string) => String(utcNoon(day).getUTCDay() || 7) as "1" | "2" | "3" | "4" | "5" | "6" | "7";

/** Montag der Woche, in der ein Tag liegt */
export const mondayOf = (day: string) => addDays(day, 1 - Number(isoWeekday(day)));

/** Kalenderwoche nach ISO 8601: Woche 1 ist die mit dem ersten Donnerstag des Jahres */
export function weekNumber(day: string): number {
  const thursday = addDays(mondayOf(day), 3);
  return Math.floor((utcNoon(thursday).getTime() - utcNoon(`${thursday.slice(0, 4)}-01-01`).getTime()) / DAY_MS / 7) + 1;
}

export function addMonths(month: string, count: number): string {
  const d = utcNoon(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + count);
  return d.toISOString().slice(0, 7);
}

/** Wochen ab Montag; Felder außerhalb des Monats sind null. */
export function monthGrid(month: string): (string | null)[] {
  const first = utcNoon(`${month}-01`);
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** Zeitpunkt, bis zu dem Daten für einen Monat in jeder Zeitzone reichen */
export function endOfMonth(month: string): number {
  return Date.parse(`${addMonths(month, 1)}-01T00:00:00Z`) + DAY_MS;
}

/** Ab hier fragt eine Buchungsseite freie Zeiten ab: heute oder der erste buchbare Tag, mit einem Tag Rand für andere Zeitzonen */
export const firstDayToLoad = (now: number, firstBookable = 0) => (Math.floor(Math.max(now, firstBookable) / DAY_MS) - 1) * DAY_MS;

/** Startzeiten (Minuten seit 1970) nach Kalendertag in der Zeitzone gruppieren. */
export function groupByDay(starts: number[], timeZone: string): Map<string, number[]> {
  const days = new Map<string, number[]>();
  for (const start of [...starts].sort((a, b) => a - b)) {
    const ms = start * 60_000;
    const day = dayInZone(ms, timeZone);
    const list = days.get(day);
    if (list) list.push(ms);
    else days.set(day, [ms]);
  }
  return days;
}

export const formatMonth = (month: string, locale: Locale = "de-DE") =>
  dateFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(utcNoon(`${month}-01`));

/** „Mittwoch, 13. Januar“ oder „Wednesday 13 January“. Manche Browser setzen im Englischen noch ein Komma, der Server nicht. */
export const formatDay = (day: string, locale: Locale = "de-DE") => {
  const text = dateFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(utcNoon(day));
  return locale === "de-DE" ? text : text.replaceAll(",", "");
};

/** „12.–24. Januar“, über den Jahreswechsel mit Jahreszahlen */
export const formatPeriod = (from: string, until: string) =>
  dateFormat("de-DE", { day: "numeric", month: "long", timeZone: "UTC" }).formatRange(utcNoon(from), utcNoon(until));

/** „Mo“ */
export const shortWeekday = (day: string) => dateFormat("de-DE", { weekday: "short", timeZone: "UTC" }).format(utcNoon(day));
