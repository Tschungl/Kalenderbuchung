import { describe, expect, it } from "vitest";
import { formatPeriod, mondayOf, shortWeekday, weekNumber } from "./calendarGrid";
import { hoursFor, partOfDay, readWeek, sideBySide } from "./weekLayout";

const at = (iso: string) => Date.parse(iso);
const block = (start: number, end: number, name = "") => ({ start, end, name });
const lanes = (blocks: ReturnType<typeof block>[]) => Object.fromEntries(sideBySide(blocks).map((b) => [b.name, `${b.lane + 1}/${b.lanes}`]));

describe("Woche", () => {
  it("beginnt am Montag und kennt ihre Nummer, auch um den Jahreswechsel", () => {
    expect(mondayOf("2026-12-30")).toBe("2026-12-28");
    expect(mondayOf("2027-01-03")).toBe("2026-12-28");
    expect(mondayOf("2027-01-04")).toBe("2027-01-04");
    // 2026 hat 53 Wochen, der 1. Januar 2027 gehört noch zur letzten. 2024 gehört schon der 30. Dezember zum neuen Jahr.
    expect(["2026-12-28", "2027-01-01", "2027-01-04", "2024-12-30", "2024-12-29", "2026-01-01"].map(weekNumber)).toEqual([53, 53, 1, 1, 52, 1]);
    expect(formatPeriod("2026-12-28", "2027-01-03", "de-DE")).toContain("2027");
    expect(shortWeekday("2026-12-30", "de-DE")).toBe("Mi");
    expect(shortWeekday("2026-12-30", "en-GB")).toBe("Wed");
  });

  it("nimmt bei Unsinn in der Adresse die aktuelle", () => {
    expect(readWeek("2027-01-06", "2026-12-30")).toBe("2027-01-04");
    for (const wanted of [undefined, "", "morgen", "2027-02-30", "0001-01-01", "9999-12-31", ["2027-01-06"], "2027-01-06' OR 1=1"]) {
      expect(readWeek(wanted, "2026-12-30"), String(wanted)).toBe("2026-12-28");
    }
  });
});

describe("Termine an einem Tag", () => {
  it("rechnet in der Zeitzone der Person", () => {
    const termin = block(at("2027-01-04T09:30:00Z"), at("2027-01-04T10:15:00Z"));
    expect(partOfDay(termin, "2027-01-04", "Europe/Berlin")).toEqual({ start: 630, end: 675 });
    expect(partOfDay(termin, "2027-01-04", "America/New_York")).toEqual({ start: 270, end: 315 });
    expect(partOfDay(termin, "2027-01-05", "Europe/Berlin")).toBeNull();
    // Auf Kiritimati wird es dabei Mitternacht
    expect(partOfDay(termin, "2027-01-04", "Pacific/Kiritimati")).toEqual({ start: 1410, end: 1440 });
    expect(partOfDay(termin, "2027-01-05", "Pacific/Kiritimati")).toEqual({ start: 0, end: 15 });
  });

  it("teilt, was über Mitternacht geht", () => {
    const nacht = block(at("2027-01-04T22:00:00Z"), at("2027-01-05T01:00:00Z"));
    expect(partOfDay(nacht, "2027-01-04", "Europe/Berlin")).toEqual({ start: 1380, end: 1440 });
    expect(partOfDay(nacht, "2027-01-05", "Europe/Berlin")).toEqual({ start: 0, end: 120 });
    // Genau um Mitternacht zu Ende: Der nächste Tag bleibt leer
    expect(partOfDay(block(at("2027-01-04T22:00:00Z"), at("2027-01-04T23:00:00Z")), "2027-01-05", "Europe/Berlin")).toBeNull();
    expect(partOfDay(block(at("2027-01-01T00:00:00Z"), at("2027-01-09T00:00:00Z")), "2027-01-05", "Europe/Berlin")).toEqual({ start: 0, end: 1440 });
  });

  it("zeigt am Tag der Zeitumstellung die Uhrzeit, die an der Wand hängt", () => {
    expect(partOfDay(block(at("2027-03-28T08:00:00Z"), at("2027-03-28T09:00:00Z")), "2027-03-28", "Europe/Berlin")).toEqual({ start: 600, end: 660 });
    expect(partOfDay(block(at("2027-10-31T09:00:00Z"), at("2027-10-31T10:00:00Z")), "2027-10-31", "Europe/Berlin")).toEqual({ start: 600, end: 660 });
  });

  it("stellt nebeneinander, was sich überschneidet", () => {
    expect(lanes([block(600, 660, "a"), block(660, 720, "b")])).toEqual({ a: "1/1", b: "1/1" });
    expect(lanes([block(600, 660, "a"), block(630, 690, "b"), block(690, 720, "c")])).toEqual({ a: "1/2", b: "2/2", c: "1/1" });
    // c passt wieder in die erste Spalte, gehört aber zur selben Gruppe
    expect(lanes([block(600, 660, "a"), block(630, 720, "b"), block(660, 700, "c")])).toEqual({ a: "1/2", b: "2/2", c: "1/2" });
    expect(lanes([block(600, 700, "a"), block(600, 700, "b"), block(600, 700, "c")])).toEqual({ a: "1/3", b: "2/3", c: "3/3" });
    // Zehn Minuten sind höher gezeichnet und brauchen deshalb Platz
    expect(lanes([block(600, 610, "a"), block(610, 620, "b"), block(640, 650, "c")])).toEqual({ a: "1/2", b: "2/2", c: "1/1" });
    expect(sideBySide([])).toEqual([]);
  });

  it("zeigt so viele Stunden wie nötig", () => {
    expect(hoursFor([])).toEqual({ from: 8, to: 18 });
    expect(hoursFor([block(600, 660)])).toEqual({ from: 8, to: 18 });
    expect(hoursFor([block(405, 450), block(1080, 1125)])).toEqual({ from: 6, to: 19 });
    expect(hoursFor([block(0, 120), block(1430, 1440)])).toEqual({ from: 0, to: 24 });
  });
});
