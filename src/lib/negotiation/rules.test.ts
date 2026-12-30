import { describe, expect, it } from "vitest";
import { computeSlots, type WeeklyHours } from "@/lib/availability";
import { assistantAsksFirst, classifySlots, extendWeekly, parseRules } from "./rules";

const weekly = { "1": [{ start: "09:00", end: "17:00" }] };

describe("Verhandlungsregeln", () => {
  it("füllt Standardwerte und ignoriert Unsinn", () => {
    expect(parseRules(null).enabled).toBe(false);
    expect(parseRules({ enabled: true, extendedEnd: "kaputt" }).enabled).toBe(false); // ungültig -> Standard
    expect(parseRules({ enabled: true }).hours["1"]).toEqual([{ start: "08:00", end: "19:00" }]);
  });

  it("übernimmt die früheren Einstellungen", () => {
    const old = { enabled: true, extendedStart: "07:00", extendedEnd: "20:00", autoBookExtended: false };
    const range = [{ start: "07:00", end: "20:00" }];
    expect(parseRules(old)).toMatchObject({ approval: "always", hours: { "1": range, "5": range } });
    expect(parseRules(old).hours["6"]).toBeUndefined();
    expect(parseRules({ ...old, allowWeekends: true, autoBookExtended: true })).toMatchObject({ approval: "never", hours: { "7": range } });
  });

  it("fragt auf Wunsch bei jedem Termin zuerst den Gastgeber", () => {
    const asks = (rules: object, requiresConfirmation = false) => assistantAsksFirst({ requiresConfirmation }, parseRules(rules));
    expect(asks({ enabled: true })).toBe(true);
    expect(asks({ enabled: true, approval: "outside" })).toBe(false);
    expect(asks({ enabled: true, approval: "outside" }, true)).toBe(true);
    // Ausgeschaltet stellt der Assistent nur die Fragen des Gastgebers
    expect(asks({ enabled: false })).toBe(false);
  });

  it("lässt die Mittagspause frei, solange sie nicht ohnehin buchbar ist", () => {
    const hours = { "1": [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "19:00" }], "6": [{ start: "10:00", end: "12:00" }] };
    const rules = parseRules({ enabled: true, hours });
    const work = { "1": [{ start: "09:00", end: "12:00" }, { start: "13:30", end: "17:00" }], "2": [{ start: "09:00", end: "10:00" }] };
    expect(extendWeekly(work, rules)).toEqual({
      "1": [{ start: "08:00", end: "09:00" }, { start: "09:00", end: "12:00" }, { start: "13:00", end: "13:30" }, { start: "13:30", end: "17:00" }, { start: "17:00", end: "19:00" }],
      "2": work["2"],
      "6": hours["6"],
    });
    expect(extendWeekly(weekly, rules)["1"]).toEqual([{ start: "08:00", end: "09:00" }, { start: "09:00", end: "17:00" }, { start: "17:00", end: "19:00" }]);
  });

  it("erweitert Werktage, Wochenende nur wenn erlaubt", () => {
    const rules = parseRules({ enabled: true, extendedStart: "08:00", extendedEnd: "19:00" });
    const ext = extendWeekly(weekly, rules);
    // Das reguläre Fenster bleibt erhalten, damit das Zeitraster gleich bleibt
    expect(ext["1"]).toEqual([
      { start: "08:00", end: "09:00" },
      { start: "09:00", end: "17:00" },
      { start: "17:00", end: "19:00" },
    ]);
    expect(ext["2"]).toEqual([{ start: "08:00", end: "19:00" }]);
    expect(ext["6"]).toBeUndefined();
    expect(extendWeekly(weekly, parseRules({ enabled: true, allowWeekends: true }))["6"]).toBeDefined();
  });

  it("enthält alle regulären Zeiten, auch wenn die Schrittweite nicht in die Stunde passt", () => {
    const rules = parseRules({ enabled: true, extendedStart: "08:00", extendedEnd: "19:00" });
    const hours = { "1": [{ start: "09:00", end: "12:00" }, { start: "13:15", end: "17:00" }] };
    const starts = (weekly: WeeklyHours) =>
      computeSlots({
        mode: "SINGLE",
        durationMin: 45,
        stepMin: 45,
        rangeStart: new Date("2026-12-07T00:00:00Z"),
        rangeEnd: new Date("2026-12-08T00:00:00Z"),
        now: new Date("2026-12-01T00:00:00Z"),
        hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy: [] }],
      }).map((s) => s.start.toISOString().slice(11, 16));
    const regular = starts(hours);
    const extended = starts(extendWeekly(hours, rules));
    expect(regular).toEqual(["08:00", "08:45", "09:30", "10:15", "12:15", "13:00", "13:45", "14:30", "15:15"]);
    expect(extended).toEqual(expect.arrayContaining(regular));
    expect(extended).toContain("07:45"); // 8:45 bis 9:30 Uhr Berlin, über die Grenze zweier Fenster
  });

  it("ordnet Slots als regulär, automatisch oder mit Freigabe ein", () => {
    const base = {
      mode: "SINGLE" as const,
      durationMin: 60,
      stepMin: 60,
      rangeStart: new Date("2026-12-07T00:00:00Z"),
      rangeEnd: new Date("2026-12-08T00:00:00Z"),
      now: new Date("2026-12-01T00:00:00Z"),
    };
    const rules = parseRules({ enabled: true, extendedStart: "08:00", extendedEnd: "19:00" });
    const regular = computeSlots({ ...base, hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy: [] }] });
    const extended = computeSlots({
      ...base,
      hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly: extendWeekly(weekly, rules), busy: [] }],
    });
    const classified = classifySlots(regular, extended, rules, "Europe/Berlin");
    const kindAt = (iso: string) => classified.find((c) => c.start === iso)?.kind;
    expect(kindAt("2026-12-07T09:00:00.000Z")).toBe("regular"); // 10 Uhr Berlin
    expect(kindAt("2026-12-07T07:00:00.000Z")).toBe("approval"); // 8 Uhr Berlin
    expect(kindAt("2026-12-07T17:00:00.000Z")).toBe("approval"); // 18 Uhr Berlin

    const auto = classifySlots(regular, extended, { ...rules, approval: "never" }, "Europe/Berlin");
    expect(auto.find((c) => c.start === "2026-12-07T17:00:00.000Z")?.kind).toBe("auto");
  });
});
