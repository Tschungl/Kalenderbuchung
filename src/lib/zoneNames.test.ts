import { describe, expect, it } from "vitest";
import { zoneGroups, zoneName } from "./zoneNames";

describe("Namen der Zeitzonen", () => {
  it("nennt Orte in der Sprache des Kunden", () => {
    const zones = ["Europe/Vienna", "America/New_York", "America/Argentina/Buenos_Aires", "UTC"];
    expect(zones.map((zone) => zoneName(zone))).toEqual(["Wien", "New York", "Argentina, Buenos Aires", "UTC"]);
    expect(zones.map((zone) => zoneName(zone, "en-GB"))).toEqual(["Vienna", "New York", "Argentina, Buenos Aires", "UTC"]);
  });

  it("stellt die eigene Weltgegend nach vorn und enthält jede Zeitzone genau einmal", () => {
    const groups = zoneGroups("Asia/Tokyo");
    expect(groups[0].label).toBe("Asien");
    expect(zoneGroups("Asia/Tokyo", "en-GB")[0].label).toBe("Asia");
    const zones = groups.flatMap((g) => g.zones);
    expect(new Set(zones).size).toBe(zones.length);
    expect(zones).toEqual(expect.arrayContaining(Intl.supportedValuesOf("timeZone")));
  });

  it("kennt auch Zeitzonen, die der Browser nicht auflistet", () => {
    expect(zoneGroups("Etc/GMT+5")[0].zones).toEqual(["Etc/GMT+5"]);
  });
});
