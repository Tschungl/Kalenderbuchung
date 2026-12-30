/** Reine Datumsfunktionen für den Monatskalender. Tage sind "YYYY-MM-DD", Monate "YYYY-MM". */
import { dateFormat } from "@/lib/format";
import type { T as Texts } from "@/lib/texts/team";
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
export const monthGrid = (month: string) => monthView(month).map((day) => (day && monthOf(day) === month ? day : null));

/**
 * Tage, die der Kalender einer Buchungsseite zu einem Monat zeigt: ganze Wochen ab Montag, hinten mit den ersten Tagen des
 * nächsten Monats. Sind vom laufenden Monat zwei Wochen vorbei, sind es fünf Wochen ab heute. Sonst sähe ein Kunde am 30. nur
 * noch zwei Tage. Weiter als die Ansicht des nächsten Monats reicht das nie.
 */
export function monthView(month: string, today = ""): (string | null)[] {
  const first = `${month}-01`;
  const next = `${addMonths(month, 1)}-01`;
  const monday = mondayOf(first);
  const late = monthOf(today) === month && today >= addDays(monday, 14);
  const start = late ? mondayOf(today) : monday;
  const weeks = late ? 5 : Math.ceil((utcNoon(next).getTime() - utcNoon(monday).getTime()) / DAY_MS / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i)).map((day) => (day < first ? null : day));
}

/** Wohin der Kalender weiterblättert: zum nächsten Monat, der noch nicht ganz zu sehen ist */
export function monthAfter(month: string, today: string) {
  const [next, overNext] = [addMonths(month, 1), addMonths(month, 2)];
  return addDays(monthView(month, today).at(-1)!, 1) >= `${overNext}-01` ? overNext : next;
}

/** Zeitpunkt, bis zu dem Daten für einen Tag in jeder Zeitzone reichen */
export const endOfDay = (day: string) => Date.parse(`${addDays(day, 1)}T00:00:00Z`) + DAY_MS;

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

export const formatMonth = (month: string, locale: Locale) =>
  dateFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(utcNoon(`${month}-01`));

/** Überschrift über den Tagen aus `monthView`: „Januar 2027“, am Monatsende „Dezember 2026 – Januar 2027“ */
export function formatView(month: string, days: (string | null)[], locale: Locale) {
  // Es zählt der letzte Montag, nicht die paar Tage bis zum Ende seiner Woche
  const last = monthOf(days.at(-7)!);
  const name = formatMonth(month, locale);
  if (last === month) return name;
  return `${month.slice(0, 4) === last.slice(0, 4) ? name.replace(/ \d+$/, "") : name} – ${formatMonth(last, locale)}`;
}

/** „Mittwoch, 13. Januar“ oder „Wednesday 13 January“. Manche Browser setzen im Englischen noch ein Komma, der Server nicht. */
export const formatDay = (day: string, locale: Locale) => {
  const text = dateFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(utcNoon(day));
  return locale === "de-DE" ? text : text.replaceAll(",", "");
};

/** Einträge einer Liste nach Tagen, mit Überschriften wie „Heute, Montag, 4. Januar“ */
export function daysOf<T>(items: T[], timeOf: (item: T) => Date, timeZone: string, t: Texts) {
  const today = dayInZone(Date.now(), timeZone);
  const near: Record<string, string> = { [addDays(today, -1)]: t("Gestern, ", "Yesterday, "), [today]: t("Heute, ", "Today, "), [addDays(today, 1)]: t("Morgen, ", "Tomorrow, ") };
  const days: { day: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const day = dayInZone(timeOf(item).getTime(), timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, label: `${near[day] ?? ""}${formatDay(day, t.locale)}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`}`, items: [] });
    days.at(-1)!.items.push(item);
  }
  return days;
}

/** „12.–24. Januar“, über den Jahreswechsel mit Jahreszahlen */
export const formatPeriod = (from: string, until: string, locale: Locale) =>
  dateFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).formatRange(utcNoon(from), utcNoon(until));

/** „Mo“ */
export const shortWeekday = (day: string, locale: Locale) => dateFormat(locale, { weekday: "short", timeZone: "UTC" }).format(utcNoon(day));
