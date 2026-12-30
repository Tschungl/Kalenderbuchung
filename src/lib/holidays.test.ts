import { describe, expect, it } from "vitest";
import { computeStarts, type WeeklyHours } from "./availability";
import { HOLIDAY_REGIONS, easterSunday, holidayOverrides, holidaysOf, nextHolidays } from "./holidays";

const dates = (region: string, year: number) => holidaysOf(region, year).map((h) => h.date.slice(5));

describe("Feiertage", () => {
  it("kennt den Ostersonntag", () => {
    expect([2024, 2025, 2026, 2027, 2028, 2030, 2038].map(easterSunday)).toEqual([
      "2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2030-04-21", "2038-04-25",
    ]);
  });

  // Vergleichsdaten: kalenderpedia.de (Deutschland) und absentify.com (Österreich) für 2027
  it("kennt die Feiertage 2027 je Region", () => {
    const national = ["01-01", "03-26", "03-29", "05-01", "05-06", "05-17", "10-03", "12-25", "12-26"];
    const plus = (...more: string[]) => [...national, ...more].sort();
    expect(dates("DE", 2027)).toEqual(national);
    expect(dates("DE-BW", 2027)).toEqual(plus("01-06", "05-27", "11-01"));
    expect(dates("DE-BY", 2027)).toEqual(plus("01-06", "05-27", "11-01"));
    expect(dates("DE-BY-MH", 2027)).toEqual(plus("01-06", "05-27", "08-15", "11-01"));
    expect(dates("DE-BE", 2027)).toEqual(plus("03-08"));
    expect(dates("DE-BB", 2027)).toEqual(plus("03-28", "05-16", "10-31"));
    expect(dates("DE-HE", 2027)).toEqual(plus("05-27"));
    expect(dates("DE-MV", 2027)).toEqual(plus("03-08", "10-31"));
    expect(dates("DE-NW", 2027)).toEqual(plus("05-27", "11-01"));
    expect(dates("DE-SL", 2027)).toEqual(plus("05-27", "08-15", "11-01"));
    expect(dates("DE-SN", 2027)).toEqual(plus("10-31", "11-17"));
    expect(dates("DE-ST", 2027)).toEqual(plus("01-06", "10-31"));
    expect(dates("DE-TH", 2027)).toEqual(plus("09-20", "10-31"));
    expect(dates("AT", 2027)).toEqual(["01-01", "01-06", "03-29", "05-01", "05-06", "05-17", "05-27", "08-15", "10-26", "11-01", "12-08", "12-25", "12-26"]);
    // Einmaliger Feiertag in Berlin
    expect(dates("DE-BE", 2028)).toContain("06-17");
    expect(dates("DE-BB", 2028)).not.toContain("06-17");
    expect(holidaysOf("XX", 2027)).toEqual([]);
    for (const region of Object.keys(HOLIDAY_REGIONS)) expect(new Set(dates(region, 2027)).size).toBe(dates(region, 2027).length);
  });

  // Vergleichsdaten: 5 U.S.C. 6103 (USA), DoPT-Liste 2027 (Indien), Kabinettsbeschluss 27/2024 und erwartete Mondtage (Emirate)
  it("kennt die Feiertage 2027 in den USA, Indien und den Emiraten", () => {
    // Juneteenth und Weihnachten am Samstag, Unabhängigkeitstag am Sonntag, dazu Neujahr 2028 am Samstag
    expect(dates("US", 2027)).toEqual([
      "01-01", "01-18", "02-15", "05-31", "06-18", "06-19", "07-04", "07-05", "09-06", "10-11", "11-11", "11-25", "12-24", "12-25", "12-31",
    ]);
    expect(holidaysOf("US", 2027).at(-1)).toEqual({ date: "2027-12-31", name: { de: "Neujahr, Ersatztag", en: "New Year’s Day (observed)" } });
    expect(dates("US", 2028)).toEqual(["01-01", "01-17", "02-21", "05-29", "06-19", "07-04", "09-04", "10-09", "11-10", "11-11", "11-23", "12-25"]);
    expect(dates("IN", 2027)).toEqual(["01-26", "08-15", "10-02"]);
    expect(dates("IN-GOV", 2027)).toEqual([
      "01-26", "03-10", "03-23", "03-26", "04-14", "04-15", "04-19", "05-17", "05-20", "06-16", "08-15", "08-25", "10-02", "10-09", "10-29", "11-14", "12-25",
    ]);
    // Zwei Feiertage an einem Tag stehen zusammen
    expect(holidaysOf("IN-GOV", 2027).find((h) => h.date === "2027-08-15")?.name).toEqual({ de: "Unabhängigkeitstag, Geburtstag des Propheten", en: "Independence Day, Prophet’s Birthday" });
    expect(dates("AE", 2027)).toEqual(["01-01", "03-09", "03-10", "03-11", "05-15", "05-16", "05-17", "05-18", "06-06", "08-14", "12-02", "12-03"]);
    // 2030 hat der Ramadan 30 Tage, der letzte ist auch frei
    expect(dates("AE", 2030).slice(1, 5)).toEqual(["02-03", "02-04", "02-05", "02-06"]);
  });

  it("hat für jedes Jahr bis 2035 alle Feiertage nach dem Mond", () => {
    const named = (region: string, year: number) => new Set(holidaysOf(region, year).flatMap((h) => h.name.de.split(", ")));
    for (let year = 2026; year <= 2035; year++) {
      expect(named("IN-GOV", year).size).toBe(17 + 1);
      expect([...named("AE", year)].filter((name) => name !== "Ende des Ramadan")).toHaveLength(7);
    }
  });

  it("findet den Buß- und Bettag immer am Mittwoch vor dem 23. November", () => {
    const days = [2025, 2026, 2027, 2028, 2029, 2030].map((y) => holidaysOf("DE-SN", y).find((h) => h.name.de === "Buß- und Bettag")!.date);
    expect(days).toEqual(["2025-11-19", "2026-11-18", "2027-11-17", "2028-11-22", "2029-11-21", "2030-11-20"]);
  });

  it("nennt die nächsten Feiertage über den Jahreswechsel hinweg", () => {
    expect(nextHolidays("DE", "2026-12-26", 3).map((h) => `${h.date} ${h.name.de}`)).toEqual([
      "2026-12-26 2. Weihnachtstag", "2027-01-01 Neujahr", "2027-03-26 Karfreitag",
    ]);
  });

  it("macht Feiertage frei, außer die Person hat für den Tag eigene Zeiten eingetragen", () => {
    const workdays: WeeklyHours = Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [{ start: "09:00", end: "10:00" }]]));
    const [rangeStart, rangeEnd] = [new Date("2027-03-25T00:00:00Z"), new Date("2027-03-31T00:00:00Z")];
    const startDays = (region: string | null, own: { date: string; intervals: { start: string; end: string }[] }[] = []) =>
      computeStarts({
        hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly: workdays, overrides: [...holidayOverrides(region, rangeStart, rangeEnd), ...own], busy: [] }],
        mode: "SINGLE",
        durationMin: 60,
        maxDaysAhead: 365,
        now: new Date("2027-01-01T00:00:00Z"),
        rangeStart,
        rangeEnd,
      }).map(({ start }) => new Date(start).toISOString().slice(5, 10));
    expect(startDays(null)).toEqual(["03-25", "03-26", "03-29", "03-30"]);
    expect(startDays("DE")).toEqual(["03-25", "03-30"]);
    expect(startDays("DE", [{ date: "2027-03-26", intervals: [{ start: "12:00", end: "13:00" }] }])).toEqual(["03-25", "03-26", "03-30"]);
  });
});
