import { addDays } from "@/lib/calendarGrid";
import type { DateOverride } from "@/lib/availability";
import { both, type Both } from "@/lib/texts/team";

/**
 * Gesetzliche Feiertage in Deutschland und Österreich, berechnet statt eingekauft.
 * Nicht dabei ist, was nur in einzelnen Städten gilt, z.B. das Augsburger Friedensfest.
 */
export const HOLIDAY_REGIONS: Record<string, Both> = {
  DE: both("Deutschland (nur bundesweite)", "Germany (nationwide only)"),
  "DE-BW": both("Baden-Württemberg", "Baden-Württemberg"),
  "DE-BY": both("Bayern", "Bavaria"),
  "DE-BY-MH": both("Bayern mit Mariä Himmelfahrt", "Bavaria including Assumption Day"),
  "DE-BE": both("Berlin", "Berlin"),
  "DE-BB": both("Brandenburg", "Brandenburg"),
  "DE-HB": both("Bremen", "Bremen"),
  "DE-HH": both("Hamburg", "Hamburg"),
  "DE-HE": both("Hessen", "Hesse"),
  "DE-MV": both("Mecklenburg-Vorpommern", "Mecklenburg-Western Pomerania"),
  "DE-NI": both("Niedersachsen", "Lower Saxony"),
  "DE-NW": both("Nordrhein-Westfalen", "North Rhine-Westphalia"),
  "DE-RP": both("Rheinland-Pfalz", "Rhineland-Palatinate"),
  "DE-SL": both("Saarland", "Saarland"),
  "DE-SN": both("Sachsen", "Saxony"),
  "DE-ST": both("Sachsen-Anhalt", "Saxony-Anhalt"),
  "DE-SH": both("Schleswig-Holstein", "Schleswig-Holstein"),
  "DE-TH": both("Thüringen", "Thuringia"),
  AT: both("Österreich", "Austria"),
};

export type Holiday = { date: string; name: Both };

/** `on`: fester Tag „MM-TT“, Tage nach Ostersonntag oder eigene Berechnung. `where`: Regionen, „DE“ gilt überall in Deutschland. */
type Rule = { name: Both; on: string | number | ((year: number) => string); where: string };

const RULES: Rule[] = [
  { name: both("Neujahr", "New Year’s Day"), on: "01-01", where: "DE AT" },
  { name: both("Heilige Drei Könige", "Epiphany"), on: "01-06", where: "DE-BW DE-BY DE-ST AT" },
  { name: both("Frauentag", "Women’s Day"), on: "03-08", where: "DE-BE DE-MV" },
  { name: both("Karfreitag", "Good Friday"), on: -2, where: "DE" },
  { name: both("Ostersonntag", "Easter Sunday"), on: 0, where: "DE-BB" },
  { name: both("Ostermontag", "Easter Monday"), on: 1, where: "DE AT" },
  { name: both("Tag der Arbeit", "Labour Day"), on: "05-01", where: "DE AT" },
  { name: both("Christi Himmelfahrt", "Ascension Day"), on: 39, where: "DE AT" },
  { name: both("Pfingstsonntag", "Whit Sunday"), on: 49, where: "DE-BB" },
  { name: both("Pfingstmontag", "Whit Monday"), on: 50, where: "DE AT" },
  { name: both("Fronleichnam", "Corpus Christi"), on: 60, where: "DE-BW DE-BY DE-HE DE-NW DE-RP DE-SL AT" },
  { name: both("Mariä Himmelfahrt", "Assumption Day"), on: "08-15", where: "DE-BY-MH DE-SL AT" },
  { name: both("Weltkindertag", "Children’s Day"), on: "09-20", where: "DE-TH" },
  { name: both("Tag der Deutschen Einheit", "German Unity Day"), on: "10-03", where: "DE" },
  { name: both("Nationalfeiertag", "Austrian National Day"), on: "10-26", where: "AT" },
  { name: both("Reformationstag", "Reformation Day"), on: "10-31", where: "DE-BB DE-HB DE-HH DE-MV DE-NI DE-SN DE-ST DE-SH DE-TH" },
  { name: both("Allerheiligen", "All Saints’ Day"), on: "11-01", where: "DE-BW DE-BY DE-NW DE-RP DE-SL AT" },
  { name: both("Buß- und Bettag", "Day of Repentance and Prayer"), on: repentanceDay, where: "DE-SN" },
  { name: both("Mariä Empfängnis", "Immaculate Conception"), on: "12-08", where: "AT" },
  { name: both("1. Weihnachtstag", "Christmas Day"), on: "12-25", where: "DE AT" },
  { name: both("2. Weihnachtstag", "Second Day of Christmas"), on: "12-26", where: "DE AT" },
];

/** Feiertage, die es nur ein einziges Mal gibt */
const ONCE: (Holiday & { where: string })[] = [{ date: "2028-06-17", name: both("75 Jahre Volksaufstand", "75th anniversary of the 1953 uprising"), where: "DE-BE" }];

/** Ostersonntag nach der gregorianischen Osterformel */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114;
  return `${year}-${String(Math.floor(f / 31)).padStart(2, "0")}-${String((f % 31) + 1).padStart(2, "0")}`;
}

/** Der Mittwoch vor dem 23. November */
function repentanceDay(year: number): string {
  const weekday = new Date(Date.UTC(year, 10, 22)).getUTCDay();
  return addDays(`${year}-11-22`, -((weekday + 4) % 7));
}

const applies = (where: string, region: string) => where.split(" ").some((code) => region === code || region.startsWith(`${code}-`));

/** Alle Feiertage eines Jahres, nach Datum sortiert. Unbekannte Regionen haben keine. */
export function holidaysOf(region: string, year: number): Holiday[] {
  if (!Object.hasOwn(HOLIDAY_REGIONS, region)) return [];
  const easter = easterSunday(year);
  const dateOf = ({ on }: Rule) => (typeof on === "number" ? addDays(easter, on) : typeof on === "string" ? `${year}-${on}` : on(year));
  return [
    ...RULES.filter((r) => applies(r.where, region)).map((r) => ({ date: dateOf(r), name: r.name })),
    ...ONCE.filter((h) => applies(h.where, region) && h.date.startsWith(`${year}-`)).map(({ date, name }) => ({ date, name })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** Die nächsten Feiertage ab einem Tag */
export function nextHolidays(region: string, today: string, count: number): Holiday[] {
  const year = Number(today.slice(0, 4));
  return [...holidaysOf(region, year), ...holidaysOf(region, year + 1)].filter((h) => h.date >= today).slice(0, count);
}

/** Freie Tage für die Berechnung der Verfügbarkeit. Eigene Ausnahmen der Person gehen vor. */
export function holidayOverrides(region: string | null | undefined, from: Date, to: Date): DateOverride[] {
  if (!region) return [];
  const days: DateOverride[] = [];
  for (let year = from.getUTCFullYear() - 1; year <= to.getUTCFullYear() + 1; year++) {
    for (const { date } of holidaysOf(region, year)) days.push({ date, intervals: [] });
  }
  return days;
}
