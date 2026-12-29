import { describe, expect, it } from "vitest";
import { cutOut, isIgnored } from "./ignoredEvent";

const at = (h: number, m = 0) => new Date(Date.UTC(2030, 0, 14, h, m));

describe("Termin beim Verschieben ausblenden", () => {
  it("nimmt nur die Zeit des alten Termins heraus", () => {
    const hole = { start: at(10), end: at(11) };
    expect(cutOut([{ start: at(8), end: at(9) }], hole)).toEqual([{ start: at(8), end: at(9) }]);
    expect(cutOut([{ start: at(10), end: at(11) }], hole)).toEqual([]);
    // Kalender fassen direkt anschließende Termine zusammen
    expect(cutOut([{ start: at(9), end: at(12, 30) }], hole)).toEqual([
      { start: at(9), end: at(10) },
      { start: at(11), end: at(12, 30) },
    ]);
    expect(cutOut([{ start: at(9), end: at(10) }, { start: at(11), end: at(12) }], hole)).toHaveLength(2);
  });

  it("erkennt den Termin an Kennung oder iCal-UID", () => {
    const ignore = { start: at(10), end: at(11), eventId: "a", uid: "u@google.com" };
    expect(isIgnored(ignore, "a")).toBe(true);
    expect(isIgnored(ignore, "b", "u@google.com")).toBe(true);
    expect(isIgnored(ignore, "b", "x@google.com")).toBe(false);
    expect(isIgnored({ ...ignore, eventId: null, uid: null }, null, null)).toBe(false);
  });
});
