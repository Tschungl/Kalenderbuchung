import type { DateOverride, TimeRange, WeeklyHours } from "@/lib/availability";
import { addDays, isDay } from "@/lib/calendarGrid";
import { UserError } from "@/lib/formAction";
import { both, type Both } from "@/lib/texts/team";

/** Reine Funktionen für die Verfügbarkeits-Seite: Eingaben prüfen, Ausnahmen zusammenfassen. */
export const WEEKDAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_OVERRIDES = 400;

export class ScheduleError extends UserError {}

/** Sortiert Zeitfenster; lehnt verdrehte oder überlappende ab. */
export function checkRanges(ranges: unknown, label: Both): TimeRange[] {
  if (!Array.isArray(ranges)) return [];
  const result = ranges.slice(0, 10).map((r): TimeRange => {
    const { start, end } = (r ?? {}) as Partial<TimeRange>;
    if (!start || !end || !TIME.test(start) || !TIME.test(end)) throw new ScheduleError(`${label.de}: Bitte Beginn und Ende angeben.`, `${label.en}: Please enter a start and an end.`);
    if (end <= start) throw new ScheduleError(`${label.de}: Das Ende muss nach dem Beginn liegen (${start} bis ${end}).`, `${label.en}: The end must be after the start (${start} to ${end}).`);
    return { start, end };
  });
  result.sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < result.length; i++) {
    if (result[i].start < result[i - 1].end) throw new ScheduleError(`${label.de}: Die Zeiten überschneiden sich.`, `${label.en}: The times overlap.`);
  }
  return result;
}

const DAY_NAMES = [both("Montag", "Monday"), both("Dienstag", "Tuesday"), both("Mittwoch", "Wednesday"), both("Donnerstag", "Thursday"), both("Freitag", "Friday"), both("Samstag", "Saturday"), both("Sonntag", "Sunday")];

export function checkWeekly(input: unknown): WeeklyHours {
  const weekly: WeeklyHours = {};
  for (const [i, key] of WEEKDAY_KEYS.entries()) {
    const ranges = checkRanges((input as WeeklyHours | null)?.[key], DAY_NAMES[i]);
    if (ranges.length) weekly[key] = ranges;
  }
  return weekly;
}

export type Exception = { from: string; to: string; intervals: TimeRange[] };

/** Zeiträume in einzelne Tage auflösen (so speichert sie die Datenbank). Spätere Einträge gewinnen. */
export function expandExceptions(input: unknown): DateOverride[] {
  const days = new Map<string, TimeRange[]>();
  for (const e of Array.isArray(input) ? (input as Partial<Exception>[]) : []) {
    if (!isDay(e?.from) || !isDay(e?.to)) throw new ScheduleError("Ausnahmen: Bitte ein Datum angeben.", "Exceptions: Please enter a date.");
    if (e.to < e.from) throw new ScheduleError("Ausnahmen: Das Enddatum liegt vor dem Anfang.", "Exceptions: The end date is before the start.");
    const intervals = checkRanges(e.intervals, both("Ausnahmen", "Exceptions"));
    for (let d = e.from; d <= e.to; d = addDays(d, 1)) {
      days.set(d, intervals);
      if (days.size > MAX_OVERRIDES) throw new ScheduleError("Ausnahmen: Das sind zu viele Tage auf einmal.", "Exceptions: That is too many days at once.");
    }
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, intervals]) => ({ date, intervals }));
}

/** Aufeinanderfolgende Tage mit gleichen Zeiten zu einem Zeitraum zusammenfassen; Vergangenes fällt weg. */
export function groupOverrides(overrides: DateOverride[], today: string): Exception[] {
  const result: Exception[] = [];
  for (const o of [...overrides].sort((a, b) => a.date.localeCompare(b.date))) {
    if (o.date < today) continue;
    const last = result[result.length - 1];
    if (last && addDays(last.to, 1) === o.date && JSON.stringify(last.intervals) === JSON.stringify(o.intervals)) last.to = o.date;
    else result.push({ from: o.date, to: o.date, intervals: o.intervals });
  }
  return result;
}
