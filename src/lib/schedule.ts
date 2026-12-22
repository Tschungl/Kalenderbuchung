import type { DateOverride, TimeRange, WeeklyHours } from "@/lib/availability";

/** Reine Funktionen für die Verfügbarkeits-Seite: Eingaben prüfen, Ausnahmen zusammenfassen. */
export const WEEKDAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_OVERRIDES = 400;

export class ScheduleError extends Error {}

/** Sortiert Zeitfenster; lehnt verdrehte oder überlappende ab. */
export function checkRanges(ranges: unknown, label: string): TimeRange[] {
  if (!Array.isArray(ranges)) return [];
  const result = ranges.slice(0, 10).map((r): TimeRange => {
    const { start, end } = (r ?? {}) as Partial<TimeRange>;
    if (!start || !end || !TIME.test(start) || !TIME.test(end)) throw new ScheduleError(`${label}: Bitte Beginn und Ende angeben.`);
    if (end <= start) throw new ScheduleError(`${label}: Das Ende muss nach dem Beginn liegen (${start} bis ${end}).`);
    return { start, end };
  });
  result.sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < result.length; i++) {
    if (result[i].start < result[i - 1].end) throw new ScheduleError(`${label}: Die Zeiten überschneiden sich.`);
  }
  return result;
}

const DAY_NAMES = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

export function checkWeekly(input: unknown): WeeklyHours {
  const weekly: WeeklyHours = {};
  for (const [i, key] of WEEKDAY_KEYS.entries()) {
    const ranges = checkRanges((input as WeeklyHours | null)?.[key], DAY_NAMES[i]);
    if (ranges.length) weekly[key] = ranges;
  }
  return weekly;
}

export type Exception = { from: string; to: string; intervals: TimeRange[] };

const nextDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

function isDate(value: unknown): value is string {
  return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

/** Zeiträume in einzelne Tage auflösen (so speichert sie die Datenbank). Spätere Einträge gewinnen. */
export function expandExceptions(input: unknown): DateOverride[] {
  const days = new Map<string, TimeRange[]>();
  for (const e of Array.isArray(input) ? (input as Partial<Exception>[]) : []) {
    if (!isDate(e?.from) || !isDate(e?.to)) throw new ScheduleError("Ausnahmen: Bitte ein Datum angeben.");
    if (e.to < e.from) throw new ScheduleError("Ausnahmen: Das Enddatum liegt vor dem Anfang.");
    const intervals = checkRanges(e.intervals, "Ausnahmen");
    for (let d = e.from; d <= e.to; d = nextDay(d)) {
      days.set(d, intervals);
      if (days.size > MAX_OVERRIDES) throw new ScheduleError("Ausnahmen: Das sind zu viele Tage auf einmal.");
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
    if (last && nextDay(last.to) === o.date && JSON.stringify(last.intervals) === JSON.stringify(o.intervals)) last.to = o.date;
    else result.push({ from: o.date, to: o.date, intervals: o.intervals });
  }
  return result;
}
