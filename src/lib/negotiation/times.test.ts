import { describe, expect, it } from "vitest";
import type { ClassifiedSlot } from "./rules";
import { readRange, readStart, timesByDay, writeStart } from "./times";

const slot = (start: string, kind: ClassifiedSlot["kind"] = "regular"): ClassifiedSlot => ({ start: new Date(start).toISOString(), end: start, kind });

describe("Zeiten für den Assistenten", () => {
  it("ordnet nach Tagen und Uhrzeiten beim Kunden", () => {
    const slots = [slot("2027-01-11T07:00:00Z", "approval"), slot("2027-01-11T08:00:00Z"), slot("2027-01-11T23:30:00Z"), slot("2027-01-13T08:00:00Z", "auto")];
    expect(timesByDay(slots, "Europe/Berlin")).toEqual({
      days: [
        { date: "2027-01-11", weekday: "Montag", approval: ["08:00"], regular: ["09:00"] },
        { date: "2027-01-12", weekday: "Dienstag", regular: ["00:30"] },
        { date: "2027-01-13", weekday: "Mittwoch", auto: ["09:00"] },
      ],
    });
    expect(timesByDay(slots, "America/New_York").days.map((d) => d.date)).toEqual(["2027-01-11", "2027-01-13"]);
    expect(timesByDay([], "Europe/Berlin")).toEqual({ days: [], note: "In diesem Zeitraum ist nichts frei." });
  });

  it("nennt bei sehr vielen Zeiten ganze Tage und sagt, ab wann es weitergeht", () => {
    const slots = Array.from({ length: 288 * 5 }, (_, i) => slot(new Date(Date.UTC(2027, 0, 11) + i * 5 * 60_000).toISOString()));
    const { days, note } = timesByDay(slots, "UTC");
    expect(days.map((d) => d.regular?.length)).toEqual([288, 288, 288]);
    expect(note).toContain("Ab 2027-01-14");
  });

  it("liest Startzeiten in der Zeitzone des Kunden, auch rund um die Zeitumstellung", () => {
    expect(readStart("2027-01-11 09:00", "Europe/Berlin")).toEqual(new Date("2027-01-11T08:00:00Z"));
    expect(readStart("2027-07-12T09:00", "Europe/Berlin")).toEqual(new Date("2027-07-12T07:00:00Z"));
    expect(readStart("2027-01-11T08:00:00.000Z", "Asia/Tokyo")).toEqual(new Date("2027-01-11T08:00:00Z"));
    for (const time of ["2027-03-28 03:00", "2027-10-31 03:00", "2027-01-11 00:00"]) expect(writeStart(readStart(time, "Europe/Berlin")!, "Europe/Berlin")).toBe(time);
    // Ohne Zeitzone oder unmöglich: lieber nachfragen als raten
    for (const value of ["2027-01-11T08:00:00", "2027-02-31 09:00", "2027-01-11 24:00", "morgen", "", null, undefined, 5]) expect(readStart(value, "Europe/Berlin")).toBeNull();
  });

  it("grenzt den Zeitraum auf ganze Tage beim Kunden ein", () => {
    expect(readRange("2027-01-11", "2027-01-11", "Europe/Berlin")).toEqual({ from: new Date("2027-01-10T23:00:00Z"), to: new Date("2027-01-11T23:00:00Z") });
    expect(readRange("2027-03-28", "2027-03-28", "Europe/Berlin")).toEqual({ from: new Date("2027-03-27T23:00:00Z"), to: new Date("2027-03-28T22:00:00Z") });
    expect(readRange("2027-01-11", "2027-01-31", "UTC")).not.toHaveProperty("error");
    expect(readRange("2027-01-11", "2027-02-01", "UTC")).toEqual({ error: "Höchstens 21 Tage pro Abfrage." });
    expect(readRange("2027-01-11", "2027-01-10", "UTC")).toEqual({ error: "Ende liegt vor dem Anfang." });
    expect(readRange("2027-02-31", "2027-03-01", "UTC")).toHaveProperty("error");
    expect(readRange(undefined, "2027-03-01", "UTC")).toHaveProperty("error");
  });
});
