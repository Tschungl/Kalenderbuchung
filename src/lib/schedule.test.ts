import { describe, expect, it } from "vitest";
import { ScheduleError, checkWeekly, expandExceptions, groupOverrides } from "./schedule";

describe("Verfügbarkeit prüfen", () => {
  it("behält mehrere Zeitfenster pro Tag und sortiert sie", () => {
    expect(checkWeekly({ "1": [{ start: "13:00", end: "17:00" }, { start: "09:00", end: "12:00" }], "6": [] })).toEqual({
      "1": [{ start: "09:00", end: "12:00" }, { start: "13:00", end: "17:00" }],
    });
  });

  it("lehnt überlappende, verdrehte und unvollständige Zeiten ab", () => {
    expect(() => checkWeekly({ "2": [{ start: "09:00", end: "12:00" }, { start: "11:00", end: "15:00" }] })).toThrow(/Dienstag.*überschneiden/);
    expect(() => checkWeekly({ "3": [{ start: "12:00", end: "09:00" }] })).toThrow(/Mittwoch/);
    expect(() => checkWeekly({ "3": [{ start: "", end: "09:00" }] })).toThrow(ScheduleError);
  });
});

describe("Ausnahmen", () => {
  it("löst Urlaub in Tage auf und fasst ihn wieder zusammen", () => {
    const days = expandExceptions([{ from: "2026-12-30", to: "2027-01-02", intervals: [] }]);
    expect(days.map((d) => d.date)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(groupOverrides(days, "2026-12-01")).toEqual([{ from: "2026-12-30", to: "2027-01-02", intervals: [] }]);
  });

  it("trennt Zeiträume mit verschiedenen Zeiten und lässt Vergangenes weg", () => {
    const short = [{ start: "09:00", end: "12:00" }];
    expect(
      groupOverrides(
        [{ date: "2026-12-24", intervals: short }, { date: "2026-12-25", intervals: [] }, { date: "2026-12-01", intervals: [] }],
        "2026-12-10",
      ),
    ).toEqual([
      { from: "2026-12-24", to: "2026-12-24", intervals: short },
      { from: "2026-12-25", to: "2026-12-25", intervals: [] },
    ]);
  });

  it("lehnt verdrehte und zu lange Zeiträume ab", () => {
    expect(() => expandExceptions([{ from: "2026-12-24", to: "2026-12-20", intervals: [] }])).toThrow(ScheduleError);
    expect(() => expandExceptions([{ from: "2026-01-01", to: "2036-01-01", intervals: [] }])).toThrow(/zu viele/);
  });
});
