import { describe, expect, it } from "vitest";
import { seriesDates } from "./seriesDates";
import { dayInZone, formatTime } from "./zone";

const BERLIN = "Europe/Berlin";

describe("Termine einer Serie", () => {
  it("liegen immer zur selben Ortszeit am selben Wochentag, auch über die Zeitumstellung hinweg", () => {
    const dates = seriesDates(Date.parse("2027-03-16T09:00:00Z"), 1, 4, BERLIN);
    expect(dates.map((d) => `${dayInZone(d, BERLIN)} ${formatTime(d, BERLIN)}`)).toEqual(["2027-03-16 10:00", "2027-03-23 10:00", "2027-03-30 10:00", "2027-04-06 10:00"]);
    // Ab Ende März ist 10 Uhr eine Stunde früher in Weltzeit
    expect(new Date(dates[2]).toISOString()).toBe("2027-03-30T08:00:00.000Z");
  });

  it("überspringen auf Wunsch Wochen", () => {
    expect(seriesDates(Date.parse("2027-12-21T09:00:00Z"), 4, 3, BERLIN).map((d) => dayInZone(d, BERLIN))).toEqual(["2027-12-21", "2028-01-18", "2028-02-15"]);
  });
});
