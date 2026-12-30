import { describe, expect, it } from "vitest";
import { DEFAULT_HOURS, durationRange, durationsOf, periodOf, readHours, withDuration, withDurationFrom } from "./bookable";

const one = { durationMin: 30, moreDurations: [] };
const several = { durationMin: 30, moreDurations: [60, 15] };

describe("Dauer", () => {
  it("nennt alle Längen aufsteigend und kurz", () => {
    expect(durationsOf(one)).toEqual([30]);
    expect(durationsOf(several)).toEqual([15, 30, 60]);
    expect([durationRange(one), durationRange(several)]).toEqual(["30", "15–60"]);
  });

  it("übernimmt nur eine Länge, die zur Wahl steht, und behält die anderen", () => {
    expect(withDuration(several, 60)).toEqual({ durationMin: 60, moreDurations: [15, 30, 60] });
    expect(durationsOf(withDuration(several, 60)!)).toEqual([15, 30, 60]);
    expect(withDuration(several)).toBe(several);
    expect(withDuration(one, 30)).toBe(one);
    expect(withDuration(one, 60)).toBeNull();
  });

  it("liest die Länge aus der Adresse und übergeht Unsinn", () => {
    expect(withDurationFrom(several, { duration: "60" }).durationMin).toBe(60);
    expect(withDurationFrom(several, { duration: ["15", "60"] }).durationMin).toBe(15);
    for (const duration of ["", "45", "abc", "-15", "1e9", undefined, []]) expect(withDurationFrom(several, { duration }).durationMin).toBe(30);
  });
});

describe("Zeitraum", () => {
  it("reicht vom Beginn des ersten bis zum Ende des letzten Tages, auch bei der Zeitumstellung", () => {
    const period = periodOf({ bookableFrom: "2027-03-27", bookableUntil: "2027-03-28" }, "Europe/Berlin")!;
    expect([period.from, period.until].map((ms) => new Date(ms).toISOString())).toEqual(["2027-03-26T23:00:00.000Z", "2027-03-28T22:00:00.000Z"]);
  });

  it("gilt nur mit beiden Tagen", () => {
    expect(periodOf({ bookableFrom: null, bookableUntil: null }, "UTC")).toBeNull();
    expect(periodOf({ bookableFrom: "2027-03-27", bookableUntil: null }, "UTC")).toBeNull();
  });
});

it("nimmt ohne eigene Zeiten die üblichen, ausgeschaltet", () => {
  expect(readHours(null)).toBe(DEFAULT_HOURS);
  expect(DEFAULT_HOURS.enabled).toBe(false);
});
