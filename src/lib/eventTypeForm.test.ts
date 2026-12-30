import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { addDays, isDay } from "./calendarGrid";
import { parseEventTypeForm } from "./eventTypeForm";
import { UserError } from "./formAction";

const today = new Date().toISOString().slice(0, 10);

/** Ausgefülltes Formular, wie es der Browser schickt */
function parse(values: Record<string, string | string[]> = {}) {
  const data = new FormData();
  const usual = {
    title: "Erstgespräch", durationMin: "30", bufferBeforeMin: "0", bufferAfterMin: "0", minNoticeMin: "60", maxDaysAhead: "30", slotStepMin: "15",
    mode: "SINGLE", locationType: "PHONE", maxGuests: "0", visibility: "public", changeNoticeMin: "0", hostIds: "u1",
  };
  for (const [k, v] of Object.entries({ ...usual, ...values })) for (const one of [v].flat()) data.append(k, one);
  return parseEventTypeForm(data).data;
}
const error = (values: Record<string, string | string[]>) => {
  try {
    parse(values);
  } catch (err) {
    return (err as Error).message;
  }
};

describe("Dauer zur Wahl", () => {
  it("merkt sich die weiteren Längen sortiert und ohne die übliche", () => {
    expect(parse({ chooseDuration: "on", moreDurations: ["60", "15", "60", "30"] }).moreDurations).toEqual([15, 60]);
    expect(parse({ moreDurations: ["60", "15"] }).moreDurations).toEqual([]);
  });

  it("verlangt mindestens eine weitere und höchstens acht Längen", () => {
    expect(error({ chooseDuration: "on" })).toContain("weitere Dauer");
    expect(error({ chooseDuration: "on", moreDurations: "30" })).toContain("weitere Dauer");
    const many = ["15", "20", "45", "60", "75", "90", "120", "180"];
    expect(error({ chooseDuration: "on", moreDurations: many })).toContain("höchstens 8");
    expect(parse({ chooseDuration: "on", moreDurations: many.slice(1) }).moreDurations).toHaveLength(7);
    for (const wrong of ["4", "601", "abc", "20.5"]) expect(error({ chooseDuration: "on", moreDurations: wrong })).toBeTruthy();
  });
});

describe("Eigene Zeiten", () => {
  const hours = (value: unknown) => ({ hours: JSON.stringify(value) });
  const weekly = { "2": [{ start: "14:00", end: "16:00" }] };

  it("übernimmt nur, was dazugehört", () => {
    expect(parse(hours({ enabled: true, beyond: true, weekly: { ...weekly, "8": [], "3": [] }, extra: 1 })).hours).toEqual({ enabled: true, beyond: true, weekly });
    expect(parse(hours({ enabled: "ja", weekly })).hours).toEqual({ enabled: false, beyond: false, weekly });
  });

  it("nennt Fehler nur, wenn die Zeiten gelten", () => {
    const twisted = { "2": [{ start: "16:00", end: "14:00" }] };
    expect(error(hours({ enabled: true, weekly: twisted }))).toContain("Dienstag");
    expect(error(hours({ enabled: true, weekly: {} }))).toContain("mindestens einen Wochentag");
    for (const unusable of [{ enabled: false, weekly: twisted }, { weekly: {} }, null, 5, "x", []]) {
      expect(parse(hours(unusable)).hours).toMatchObject({ enabled: false, weekly: { "1": [{ start: "09:00", end: "17:00" }] } });
    }
    expect(parse({ hours: "{kaputt" }).hours.enabled).toBe(false);
  });
});

describe("Zeitraum", () => {
  const fixed = (bookableFrom: string, bookableUntil: string) => ({ period: "fixed", bookableFrom, bookableUntil });

  it("gilt nur, wenn er gewählt ist", () => {
    expect(parse(fixed(today, addDays(today, 5)))).toMatchObject({ bookableFrom: today, bookableUntil: addDays(today, 5), maxDaysAhead: 30 });
    expect(parse({ ...fixed(today, addDays(today, 5)), period: "rolling" })).toMatchObject({ bookableFrom: null, bookableUntil: null });
    // Einen abgelaufenen Meeting-Typ kann man weiter bearbeiten
    expect(parse(fixed("2026-01-01", "2026-01-31")).bookableUntil).toBe("2026-01-31");
  });

  it("lehnt unvollständige, verdrehte und zu lange Zeiträume ab", () => {
    expect(error(fixed(today, ""))).toContain("ersten und den letzten Tag");
    expect(error(fixed("2027-02-30", "2027-03-05"))).toContain("ersten und den letzten Tag");
    expect(error(fixed(addDays(today, 2), addDays(today, 1)))).toContain("vor dem ersten");
    expect(error(fixed(today, "9999-12-31"))).toContain("zwei Jahre");
    expect(error({ period: "fixed" })).toContain("ersten und den letzten Tag");
  });
});

it("übersteht jede unsinnige Angabe aus dem Browser", () => {
  const values = ["", " ", "\0", "-1", "1e308", "NaN", "null", "[]", "[[]]", '{"__proto__":{"enabled":true}}', '{"enabled":true,"weekly":{"1":[null]}}', '{"enabled":true,"weekly":{"1":[{"start":[],"end":{}}]}}', '{"enabled":true,"weekly":"x"}', "9999-12-31", "0000-00-00", "x".repeat(70_000)];
  const chosen = { chooseDuration: "on", moreDurations: "60", period: "fixed", bookableFrom: today, bookableUntil: today, hours: "{}" };
  for (const field of ["durationMin", "maxDaysAhead", ...Object.keys(chosen)]) {
    for (const value of values) {
      try {
        const { hours, moreDurations, bookableFrom, bookableUntil } = parse({ ...chosen, [field]: value });
        expect(moreDurations.every((n) => Number.isInteger(n) && n >= 5 && n <= 600)).toBe(true);
        expect([bookableFrom, bookableUntil].every((day) => day === null || isDay(day))).toBe(true);
        expect(JSON.stringify(hours.weekly)).toMatch(/^\{("[1-7]":\[(\{"start":"\d\d:\d\d","end":"\d\d:\d\d"\},?)+\],?)+\}$/);
      } catch (err) {
        expect(err instanceof UserError || err instanceof ZodError, `${field}: ${value.slice(0, 50)}: ${err}`).toBe(true);
      }
    }
  }
});
