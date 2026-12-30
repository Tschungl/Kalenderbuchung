import { describe, expect, it } from "vitest";
import { addDays, addMonths, firstDayToLoad, formatPeriod, groupByDay, isDay, monthGrid } from "./calendarGrid";

describe("Monatskalender", () => {
  it("beginnt die Woche am Montag und füllt ganze Wochen", () => {
    const grid = monthGrid("2026-12"); // 1.12.2026 ist ein Dienstag
    expect(grid.slice(0, 2)).toEqual([null, "2026-12-01"]);
    expect(grid.length % 7).toBe(0);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });

  it("wechselt über den Jahreswechsel", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
  });

  it("ordnet Zeiten dem Kalendertag der gewählten Zeitzone zu", () => {
    const start = Date.parse("2026-12-07T23:30:00Z") / 60_000;
    expect([...groupByDay([start], "Europe/Berlin").keys()]).toEqual(["2026-12-08"]);
    expect([...groupByDay([start], "America/New_York").keys()]).toEqual(["2026-12-07"]);
  });

  it("kennt nur Tage, die es gibt", () => {
    expect(["2028-02-29", "2027-12-31"].every(isDay)).toBe(true);
    expect(["2027-02-29", "2027-13-01", "2027-1-1", "27-01-01", "", " 2027-01-01", null, 20270101, ["2027-01-01"]].some(isDay)).toBe(false);
  });

  it("schreibt Zeiträume kurz", () => {
    const text = (from: string, until: string) => formatPeriod(from, until).replace(/\s/g, " ");
    expect(text("2027-01-12", "2027-01-24")).toBe("12.–24. Januar");
    expect(text("2027-01-12", "2027-01-12")).toBe("12. Januar");
    expect(text("2026-12-28", "2027-01-10")).toBe("28. Dezember 2026 – 10. Januar 2027");
  });

  it("lädt ab heute oder ab dem ersten buchbaren Tag, mit einem Tag Rand", () => {
    const [now, later] = ["2026-12-30T15:00:00Z", "2027-02-01T23:00:00Z"].map((iso) => Date.parse(iso));
    const day = (ms: number) => new Date(ms).toISOString();
    expect(day(firstDayToLoad(now))).toBe("2026-12-29T00:00:00.000Z");
    expect(day(firstDayToLoad(now, later))).toBe("2027-01-31T00:00:00.000Z");
    expect(day(firstDayToLoad(later, now))).toBe("2027-01-31T00:00:00.000Z");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});
