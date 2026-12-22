/** Reine Datumsfunktionen für den Monatskalender. Tage sind "YYYY-MM-DD", Monate "YYYY-MM". */
import { dateFormat } from "@/lib/format";

const utcNoon = (day: string) => new Date(`${day}T12:00:00Z`);

export function dayInZone(ms: number, timeZone: string): string {
  return dateFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

export const monthOf = (day: string) => day.slice(0, 7);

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
  return Date.parse(`${addMonths(month, 1)}-01T00:00:00Z`) + 86_400_000;
}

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

export const formatMonth = (month: string) =>
  dateFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(utcNoon(`${month}-01`));
export const formatDay = (day: string) =>
  dateFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(utcNoon(day));
export const formatTime = (ms: number, timeZone: string) =>
  dateFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone }).format(ms);
export const hourInZone = (ms: number, timeZone: string) =>
  Number(dateFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(ms));
