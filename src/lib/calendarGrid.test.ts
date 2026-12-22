import { describe, expect, it } from "vitest";
import { addMonths, groupByDay, monthGrid } from "./calendarGrid";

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
});
