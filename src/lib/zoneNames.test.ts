import { describe, expect, it } from "vitest";
import { zoneGroups, zoneName } from "./zoneNames";

describe("Namen der Zeitzonen", () => {
  it("nennt Orte auf Deutsch", () => {
    expect(["Europe/Vienna", "America/New_York", "America/Argentina/Buenos_Aires", "UTC"].map(zoneName)).toEqual(["Wien", "New York", "Argentina, Buenos Aires", "UTC"]);
  });

  it("stellt die eigene Weltgegend nach vorn und enthält jede Zeitzone genau einmal", () => {
    const groups = zoneGroups("Asia/Tokyo");
    expect(groups[0].label).toBe("Asien");
    const zones = groups.flatMap((g) => g.zones);
    expect(new Set(zones).size).toBe(zones.length);
    expect(zones).toEqual(expect.arrayContaining(Intl.supportedValuesOf("timeZone")));
  });

  it("kennt auch Zeitzonen, die der Browser nicht auflistet", () => {
    expect(zoneGroups("Etc/GMT+5")[0].zones).toEqual(["Etc/GMT+5"]);
  });
});
