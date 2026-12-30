import { addDays } from "@/lib/calendarGrid";
import type { DateOverride } from "@/lib/availability";
import { both, type Both } from "@/lib/texts/team";

/**
 * Gesetzliche Feiertage je Region, berechnet statt eingekauft.
 * Nicht dabei ist, was nur in einzelnen Städten gilt, z.B. das Augsburger Friedensfest, und in den USA
 * und Indien, was nur einzelne Bundesstaaten festlegen.
 *
 * Ein weiteres Land braucht einen Eintrag hier und seine Regeln in `RULES`.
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
  "IN-GOV": both("Indien (Zentralregierung)", "India (central government)"),
  IN: both("Indien (nur die drei nationalen)", "India (the three national holidays only)"),
  US: both("USA (bundesweite)", "USA (federal)"),
  AE: both("Vereinigte Arabische Emirate, auch Dubai", "United Arab Emirates, including Dubai"),
};

/** Was die Person über die Feiertage ihrer Region wissen muss, weil es sich nicht berechnen lässt */
export function holidayNote(region: string): Both | null {
  if (region === "AE") return both("Islamische Feiertage richten sich nach dem Mond und können sich kurz vorher um einen Tag verschieben. Andere legt die Regierung manchmal auf den Anfang oder das Ende der Woche.", "Islamic holidays follow the moon and may move by a day at short notice. The government sometimes moves others to the start or end of the week.");
  if (region === "IN-GOV") return both("Viele Bundesstaaten haben eigene Feiertage. Islamische Feiertage richten sich nach dem Mond und können sich kurz vorher um einen Tag verschieben.", "Many states have their own holidays. Islamic holidays follow the moon and may move by a day at short notice.");
  return null;
}

export type Holiday = { date: string; name: Both };

/**
 * `on`: fester Tag „MM-TT“, Tage nach Ostersonntag, eigene Berechnung oder eine Liste ganzer Daten.
 * `where`: Regionen, „DE“ gilt überall in Deutschland. `observed`: Am Wochenende gibt es dazu einen freien Freitag oder Montag.
 */
type Rule = { name: Both; on: string | number | ((year: number) => string) | string[]; where: string; observed?: true };

/** Der n-te Wochentag eines Monats (0 = Sonntag), `n` = -1 ist der letzte */
const nth = (n: number, weekday: number, month: number) => (year: number) => {
  // Der letzte liegt in den sieben Tagen vor dem nächsten Monat
  const from = new Date(Date.UTC(year, n < 0 ? month : month - 1, n < 0 ? -6 : 7 * n - 6));
  return addDays(from.toISOString().slice(0, 10), (weekday - from.getUTCDay() + 7) % 7);
};

const list = (days: string) => days.split(" ");
const shift = (days: string[], by: number) => days.map((day) => addDays(day, by));

/*
 * Feiertage nach dem Mond, vorausberechnet bis 2035. Danach fehlen sie, die Listen müssen also vorher verlängert werden.
 * Quelle: Python-Paket „holidays“ 0.111 (MIT). 2027 stimmt für Indien mit der amtlichen Liste überein.
 * Amtlich steht ein islamischer Feiertag erst fest, wenn der Mond gesehen wurde. Weicht er ab, hier das Datum ändern.
 * Indien sieht den Mond meistens einen Tag nach den Emiraten.
 */
const EID_AL_FITR_AE = list("2026-03-20 2027-03-09 2028-02-26 2029-02-14 2030-02-04 2031-01-24 2032-01-14 2033-01-02 2033-12-23 2034-12-12 2035-12-01");
const EID_AL_ADHA_AE = list("2026-05-27 2027-05-16 2028-05-05 2029-04-24 2030-04-13 2031-04-02 2032-03-22 2033-03-11 2034-03-01 2035-02-18");
/** Der 30. Ramadan ist zusätzlich frei, wenn der Monat 30 Tage hat */
const RAMADAN_30_AE = list("2026-03-19 2030-02-03 2033-12-22 2034-12-11 2035-11-30");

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

  // USA: die elf Feiertage des Bundes, 5 U.S.C. 6103
  { name: both("Neujahr", "New Year’s Day"), on: "01-01", where: "US", observed: true },
  { name: both("Martin Luther King Jr. Day", "Martin Luther King Jr. Day"), on: nth(3, 1, 1), where: "US" },
  { name: both("Presidents’ Day", "Presidents’ Day"), on: nth(3, 1, 2), where: "US" },
  { name: both("Memorial Day", "Memorial Day"), on: nth(-1, 1, 5), where: "US" },
  { name: both("Juneteenth", "Juneteenth"), on: "06-19", where: "US", observed: true },
  { name: both("Independence Day", "Independence Day"), on: "07-04", where: "US", observed: true },
  { name: both("Labor Day", "Labor Day"), on: nth(1, 1, 9), where: "US" },
  { name: both("Columbus Day", "Columbus Day"), on: nth(2, 1, 10), where: "US" },
  { name: both("Veterans Day", "Veterans Day"), on: "11-11", where: "US", observed: true },
  { name: both("Thanksgiving", "Thanksgiving"), on: nth(4, 4, 11), where: "US" },
  { name: both("Weihnachten", "Christmas Day"), on: "12-25", where: "US", observed: true },

  // Vereinigte Arabische Emirate: Kabinettsbeschluss 27/2024, gilt in allen Emiraten und auch für Firmen
  { name: both("Neujahr", "New Year’s Day"), on: "01-01", where: "AE" },
  { name: both("Ende des Ramadan", "End of Ramadan"), on: RAMADAN_30_AE, where: "AE" },
  { name: both("Eid al-Fitr", "Eid al-Fitr"), on: [0, 1, 2].flatMap((by) => shift(EID_AL_FITR_AE, by)), where: "AE" },
  { name: both("Arafat-Tag", "Arafat Day"), on: shift(EID_AL_ADHA_AE, -1), where: "AE" },
  { name: both("Eid al-Adha", "Eid al-Adha"), on: [0, 1, 2].flatMap((by) => shift(EID_AL_ADHA_AE, by)), where: "AE" },
  { name: both("Islamisches Neujahr", "Islamic New Year"), on: list("2026-06-15 2027-06-06 2028-05-25 2029-05-14 2030-05-03 2031-04-23 2032-04-11 2033-04-01 2034-03-21 2035-03-11"), where: "AE" },
  { name: both("Geburtstag des Propheten", "Prophet’s Birthday"), on: list("2026-08-28 2027-08-14 2028-08-03 2029-07-24 2030-07-13 2031-07-02 2032-06-20 2033-06-09 2034-05-30 2035-05-20"), where: "AE" },
  { name: both("Nationalfeiertag", "National Day"), on: "12-02", where: "AE" },
  { name: both("Nationalfeiertag", "National Day"), on: "12-03", where: "AE" },

  // Indien: Liste der Zentralregierung für Delhi. Den Ambedkar-Tag verkündet sie jedes Jahr einzeln.
  { name: both("Tag der Republik", "Republic Day"), on: "01-26", where: "IN" },
  { name: both("Unabhängigkeitstag", "Independence Day"), on: "08-15", where: "IN" },
  { name: both("Gandhi Jayanti", "Gandhi Jayanti"), on: "10-02", where: "IN" },
  { name: both("Holi", "Holi"), on: list("2026-03-04 2027-03-23 2028-03-11 2029-03-01 2030-03-20 2031-03-09 2032-03-27 2033-03-16 2034-03-05 2035-03-24"), where: "IN-GOV" },
  { name: both("Eid al-Fitr", "Eid al-Fitr"), on: list("2026-03-21 2027-03-10 2028-02-27 2029-02-15 2030-02-05 2031-01-25 2032-01-15 2033-01-03 2033-12-24 2034-12-13 2035-12-02"), where: "IN-GOV" },
  { name: both("Ram Navami", "Ram Navami"), on: list("2026-03-26 2027-04-15 2028-04-03 2029-04-22 2030-04-12 2031-04-01 2032-04-19 2033-04-07 2034-03-28 2035-04-16"), where: "IN-GOV" },
  { name: both("Mahavir Jayanti", "Mahavir Jayanti"), on: list("2026-03-31 2027-04-19 2028-04-07 2029-04-26 2030-04-16 2031-04-05 2032-04-23 2033-04-12 2034-04-01 2035-04-20"), where: "IN-GOV" },
  { name: both("Karfreitag", "Good Friday"), on: -2, where: "IN-GOV" },
  { name: both("Ambedkar Jayanti", "Ambedkar Jayanti"), on: "04-14", where: "IN-GOV" },
  { name: both("Buddha Purnima", "Buddha Purnima"), on: list("2026-05-01 2027-05-20 2028-05-08 2029-05-27 2030-05-17 2031-05-07 2032-05-25 2033-05-14 2034-05-03 2035-05-22"), where: "IN-GOV" },
  { name: both("Eid al-Adha", "Eid al-Adha"), on: list("2026-05-27 2027-05-17 2028-05-06 2029-04-25 2030-04-14 2031-04-03 2032-03-23 2033-03-12 2034-03-02 2035-02-19"), where: "IN-GOV" },
  { name: both("Muharram", "Muharram"), on: list("2026-06-26 2027-06-16 2028-06-04 2029-05-24 2030-05-13 2031-05-03 2032-04-21 2033-04-11 2034-03-31 2035-03-21"), where: "IN-GOV" },
  { name: both("Geburtstag des Propheten", "Prophet’s Birthday"), on: list("2026-08-26 2027-08-15 2028-08-04 2029-07-25 2030-07-14 2031-07-03 2032-06-21 2033-06-10 2034-05-31 2035-05-21"), where: "IN-GOV" },
  { name: both("Janmashtami", "Janmashtami"), on: list("2026-09-04 2027-08-25 2028-08-13 2029-09-01 2030-08-21 2031-08-10 2032-08-28 2033-08-17 2034-09-06 2035-08-26"), where: "IN-GOV" },
  { name: both("Dussehra", "Dussehra"), on: list("2026-10-20 2027-10-09 2028-09-27 2029-10-16 2030-10-06 2031-10-25 2032-10-14 2033-10-03 2034-10-22 2035-10-11"), where: "IN-GOV" },
  { name: both("Diwali", "Diwali"), on: list("2026-11-08 2027-10-29 2028-10-17 2029-11-05 2030-10-26 2031-11-14 2032-11-02 2033-10-22 2034-11-10 2035-10-30"), where: "IN-GOV" },
  { name: both("Guru Nanak Jayanti", "Guru Nanak Jayanti"), on: list("2026-11-24 2027-11-14 2028-11-02 2029-11-21 2030-11-10 2031-11-28 2032-11-17 2033-11-06 2034-11-25 2035-11-15"), where: "IN-GOV" },
  { name: both("Weihnachten", "Christmas Day"), on: "12-25", where: "IN-GOV" },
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
  const inYear = (date: string) => date.startsWith(`${year}-`);
  const datesOf = ({ on }: Rule) => {
    if (Array.isArray(on)) return on.filter(inYear);
    return [typeof on === "number" ? addDays(easter, on) : typeof on === "string" ? `${year}-${on}` : on(year)];
  };
  const names = new Map<string, Both>();
  const add = (date: string, name: Both) => {
    const other = names.get(date);
    names.set(date, other ? both(`${other.de}, ${name.de}`, `${other.en}, ${name.en}`) : name);
  };
  for (const rule of RULES.filter((r) => applies(r.where, region))) {
    for (const date of datesOf(rule)) add(date, rule.name);
    // Fällt Neujahr auf einen Samstag, liegt der freie Freitag noch im alten Jahr
    if (rule.observed) for (const y of [year, year + 1]) {
      const day = observedDay(`${y}-${rule.on}`);
      if (day && inYear(day)) add(day, both(`${rule.name.de}, Ersatztag`, `${rule.name.en} (observed)`));
    }
  }
  for (const h of ONCE) if (applies(h.where, region) && inYear(h.date)) add(h.date, h.name);
  return [...names].map(([date, name]) => ({ date, name })).sort((a, b) => a.date.localeCompare(b.date));
}

/** Freitag für einen Samstag, Montag für einen Sonntag, sonst nichts */
function observedDay(date: string): string | null {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 6 ? addDays(date, -1) : weekday === 0 ? addDays(date, 1) : null;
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
