import { describe, expect, it } from "vitest";
import { ALWAYS, collides, computeSlots, computeStarts, fullPeriods, rankRoundRobin, workingSpans, type RoundRobinHost, type WeeklyHours } from "./availability";

const weekly: WeeklyHours = { "1": [{ start: "09:00", end: "12:00" }] }; // nur Montag 9-12
// Montag, 7. Dezember 2026 (Winterzeit, Berlin = UTC+1)
const monday = new Date("2026-12-07T00:00:00Z");
const nextDay = new Date("2026-12-08T00:00:00Z");
const now = new Date("2026-12-01T00:00:00Z");

describe("workingSpans", () => {
  it("rechnet Wochenzeiten in die Zeitzone um", () => {
    const spans = workingSpans({ timeZone: "Europe/Berlin", weekly }, monday.getTime(), nextDay.getTime());
    expect(spans).toEqual([[Date.parse("2026-12-07T08:00:00Z"), Date.parse("2026-12-07T11:00:00Z")]]);
  });

  it("berücksichtigt Ausnahmen (z.B. Urlaub)", () => {
    const vacation = { timeZone: "Europe/Berlin", weekly, overrides: [{ date: "2026-12-07", intervals: [] }] };
    expect(workingSpans(vacation, monday.getTime(), nextDay.getTime())).toEqual([]);
  });
});

describe("computeSlots", () => {
  const base = {
    durationMin: 60,
    stepMin: 60,
    rangeStart: monday,
    rangeEnd: nextDay,
    now,
  };

  it("liefert Stundenslots innerhalb der Arbeitszeit", () => {
    const slots = computeSlots({
      ...base,
      mode: "SINGLE",
      hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy: [] }],
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual([
      "2026-12-07T08:00:00.000Z",
      "2026-12-07T09:00:00.000Z",
      "2026-12-07T10:00:00.000Z",
    ]);
  });

  it("blockiert belegte Zeiten inklusive Puffer", () => {
    const slots = computeSlots({
      ...base,
      mode: "SINGLE",
      bufferAfterMin: 15,
      hosts: [
        {
          id: "a",
          timeZone: "Europe/Berlin",
          weekly,
          busy: [{ start: new Date("2026-12-07T09:00:00Z"), end: new Date("2026-12-07T09:30:00Z") }],
        },
      ],
    });
    // 08:00-09:00 + 15 min Puffer überschneidet den Termin ab 09:00 -> fällt weg
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2026-12-07T10:00:00.000Z"]);
  });

  it("Kollektiv: nur Zeiten, an denen alle frei sind", () => {
    const slots = computeSlots({
      ...base,
      mode: "COLLECTIVE",
      hosts: [
        { id: "a", timeZone: "Europe/Berlin", weekly, busy: [] },
        {
          id: "b",
          timeZone: "Europe/Berlin",
          weekly,
          busy: [{ start: new Date("2026-12-07T08:00:00Z"), end: new Date("2026-12-07T09:00:00Z") }],
        },
      ],
    });
    expect(slots).toHaveLength(2);
    expect(slots.every((s) => s.hostIds.length === 2)).toBe(true);
  });

  it("Round Robin: Slot frei, wenn mindestens einer frei ist", () => {
    const slots = computeSlots({
      ...base,
      mode: "ROUND_ROBIN",
      hosts: [
        { id: "a", timeZone: "Europe/Berlin", weekly, busy: [] },
        {
          id: "b",
          timeZone: "Europe/Berlin",
          weekly,
          busy: [{ start: new Date("2026-12-07T08:00:00Z"), end: new Date("2026-12-07T09:00:00Z") }],
        },
      ],
    });
    expect(slots).toHaveLength(3);
    expect(slots[0].hostIds).toEqual(["a"]);
  });

  it("respektiert die Mindestvorlaufzeit", () => {
    const slots = computeSlots({
      ...base,
      now: new Date("2026-12-07T08:30:00Z"),
      minNoticeMin: 60,
      mode: "SINGLE",
      hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy: [] }],
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2026-12-07T10:00:00.000Z"]);
  });
});

describe("Pufferzeiten", () => {
  const at = (time: string) => new Date(`2026-12-07T${time}:00Z`);
  const starts = (q: Partial<Parameters<typeof computeSlots>[0]>, busy: Parameters<typeof collides>[1]) =>
    computeSlots({
      durationMin: 30,
      stepMin: 15,
      rangeStart: monday,
      rangeEnd: nextDay,
      now,
      mode: "SINGLE",
      hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy }],
      ...q,
    }).map((s) => s.start.toISOString().slice(11, 16));

  it("gelten auch, wenn nur der Meeting-Typ des bestehenden Termins sie hat", () => {
    // Bestehender Termin 9:00 bis 9:30 UTC mit 30 Minuten Nachbereitung, der neue hat keine Puffer
    const busy = [{ start: at("09:00"), end: at("09:30"), bufferAfterMin: 30 }];
    expect(starts({}, busy)).toEqual(["08:00", "08:15", "08:30", "10:00", "10:15", "10:30"]);
  });

  it("zählen zwischen zwei Terminen nicht doppelt", () => {
    const busy = [{ start: at("09:00"), end: at("09:30"), bufferBeforeMin: 15, bufferAfterMin: 15 }];
    expect(starts({ bufferBeforeMin: 15, bufferAfterMin: 15 }, busy)).toEqual(["08:00", "08:15", "09:45", "10:00", "10:15", "10:30"]);
  });

  it("gelten für einen einzelnen geprüften Termin genauso", () => {
    const busy = [{ start: at("09:00"), end: at("09:30") }];
    expect(collides({ start: at("09:30"), end: at("10:00") }, busy)).toBe(false);
    expect(collides({ start: at("09:30"), end: at("10:00"), bufferBeforeMin: 5 }, busy)).toBe(true);
    expect(collides({ start: at("08:30"), end: at("09:00"), bufferAfterMin: 5 }, busy)).toBe(true);
  });
});

describe("Zeitraster", () => {
  const berlin = (weekly: WeeklyHours, durationMin: number, stepMin = durationMin) =>
    computeSlots({
      durationMin,
      stepMin,
      rangeStart: monday,
      rangeEnd: nextDay,
      now,
      mode: "SINGLE",
      hosts: [{ id: "a", timeZone: "Europe/Berlin", weekly, busy: [] }],
    }).map((s) => s.start.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }));

  it("beginnt mit der Arbeitszeit, auch bei Schritten, die nicht in die Stunde passen", () => {
    expect(berlin(weekly, 45)).toEqual(["09:00", "09:45", "10:30", "11:15"]);
    expect(berlin({ "1": [{ start: "09:10", end: "12:00" }] }, 50)).toEqual(["09:10", "10:00", "10:50"]);
  });

  it("beginnt nach der Mittagspause neu", () => {
    expect(berlin({ "1": [{ start: "09:00", end: "11:00" }, { start: "12:30", end: "14:45" }] }, 45)).toEqual(["09:00", "09:45", "12:30", "13:15", "14:00"]);
  });

  it("lässt Termine über die Grenze zweier anschließender Zeitfenster zu", () => {
    expect(berlin({ "1": [{ start: "09:00", end: "10:30" }, { start: "10:30", end: "12:00" }] }, 60)).toEqual(["09:00", "10:00", "10:30"]);
  });

  it("rechnet 23:59 als Ende des Tages", () => {
    expect(berlin({ "1": [{ start: "22:00", end: "23:59" }] }, 60)).toEqual(["22:00", "23:00"]);
  });

  it("richtet sich beim Kollektiv nach der gemeinsamen Arbeitszeit", () => {
    const slots = computeSlots({
      durationMin: 60,
      stepMin: 60,
      rangeStart: monday,
      rangeEnd: nextDay,
      now,
      mode: "COLLECTIVE",
      hosts: [
        { id: "a", timeZone: "Europe/Berlin", weekly, busy: [] },
        { id: "b", timeZone: "Europe/Berlin", weekly: { "1": [{ start: "09:30", end: "12:00" }] }, busy: [] },
      ],
    });
    expect(slots.map((s) => s.start.toISOString().slice(11, 16))).toEqual(["08:30", "09:30"]);
  });
});

describe("Eigene Zeiten eines Meeting-Typs", () => {
  type Hosts = Parameters<typeof computeSlots>[0]["hosts"];
  const host = (weekly: WeeklyHours, more: Partial<Hosts[number]> = {}) => ({ id: "a", timeZone: "Europe/Berlin", weekly, busy: [], ...more });
  const starts = (hosts: Hosts, own: WeeklyHours, more: Partial<Parameters<typeof computeSlots>[0]> = {}) =>
    computeSlots({
      durationMin: 60, stepMin: 30, rangeStart: monday, rangeEnd: nextDay, now, mode: "SINGLE", hosts, hours: { timeZone: "Europe/Berlin", weekly: own }, ...more,
    }).map((s) => s.start.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }));

  it("schränken die Arbeitszeit ein, auch auf einzelne Wochentage", () => {
    expect(starts([host(weekly)], { "1": [{ start: "10:00", end: "11:30" }] })).toEqual(["10:00", "10:30"]);
    expect(starts([host(weekly)], { "2": [{ start: "10:00", end: "11:30" }] })).toEqual([]);
    // Was über die Arbeitszeit hinausgeht, ist nicht buchbar
    expect(starts([host(weekly)], { "1": [{ start: "07:00", end: "10:30" }] })).toEqual(["09:00", "09:30"]);
  });

  it("legen mit der Arbeitszeit fest, wo das Raster beginnt", () => {
    const own = { "1": [{ start: "09:00", end: "10:00" }, { start: "10:20", end: "12:00" }] };
    expect(starts([host({ "1": [{ start: "09:10", end: "12:00" }] })], own, { durationMin: 30 })).toEqual(["09:10", "10:20", "10:50", "11:20"]);
  });

  it("gelten in der Zeitzone des Meeting-Typs", () => {
    // 9 bis 12 Uhr in London ist 10 bis 13 Uhr in Berlin
    expect(starts([host(weekly, { timeZone: "Europe/London" })], { "1": [{ start: "09:00", end: "11:30" }] })).toEqual(["10:00", "10:30"]);
  });

  it("gelten im Team für jeden, Urlaub zählt auch rund um die Uhr", () => {
    const own = { "1": [{ start: "18:00", end: "20:00" }] };
    const away = [{ date: "2026-12-07", intervals: [] }];
    const team = [host(ALWAYS), host(ALWAYS, { id: "b", busy: [{ start: new Date("2026-12-07T17:00:00Z"), end: new Date("2026-12-07T18:00:00Z") }] })];
    expect(starts(team, own, { mode: "COLLECTIVE" })).toEqual(["19:00"]);
    expect(starts(team, own, { mode: "ROUND_ROBIN" })).toEqual(["18:00", "18:30", "19:00"]);
    expect(starts([host(ALWAYS, { overrides: away })], own)).toEqual([]);
  });
});

describe("Mehrere Längen", () => {
  const at = (time: string) => new Date(`2026-12-07T${time}:00Z`);
  /** Zu jeder Startzeit (Weltzeit), wie viele der längeren Termine auch noch passen */
  const longer = (hosts: Parameters<typeof computeStarts>[0]["hosts"], more: Partial<Parameters<typeof computeStarts>[0]> = {}) =>
    computeStarts({ durationMin: 30, longerMin: [60, 90], stepMin: 30, rangeStart: monday, rangeEnd: nextDay, now, mode: "SINGLE", hosts, ...more }).map(
      ({ start, longer }) => `${new Date(start).toISOString().slice(11, 16)} ${longer}`,
    );
  const host = (busy: [string, string][], id = "a") => ({ id, timeZone: "UTC", weekly: { "1": [{ start: "08:00", end: "10:30" }] }, busy: busy.map(([start, end]) => ({ start: at(start), end: at(end) })) });

  it("zählt bis zum Ende der Arbeitszeit und bis zum nächsten Termin", () => {
    expect(longer([host([])])).toEqual(["08:00 2", "08:30 2", "09:00 2", "09:30 1", "10:00 0"]);
    expect(longer([host([["09:00", "09:30"]])])).toEqual(["08:00 1", "08:30 0", "09:30 1", "10:00 0"]);
    // Pufferzeiten gelten für jede Länge
    expect(longer([host([["09:00", "09:30"]])], { bufferAfterMin: 15 })).toEqual(["08:00 0", "09:30 1", "10:00 0"]);
  });

  it("zählt im Team nur, wenn eine Person die ganze Zeit frei ist", () => {
    const team = [host([["08:30", "10:30"]], "a"), host([["08:00", "08:30"]], "b")];
    expect(longer(team, { mode: "ROUND_ROBIN" })).toEqual(["08:00 0", "08:30 2", "09:00 2", "09:30 1", "10:00 0"]);
    expect(longer([host([["09:30", "10:30"]], "a"), host([["08:00", "08:30"]], "b")], { mode: "COLLECTIVE" })).toEqual(["08:30 1", "09:00 0"]);
  });
});

describe("Verteilung im Team (Round Robin)", () => {
  /** Vergibt Termine nacheinander und zählt, wer wie viele bekommt. */
  function assign(hosts: RoundRobinHost[], count: number, free = hosts.map((h) => h.id)) {
    const got: Record<string, number> = {};
    for (let i = 0; i < count; i++) {
      const [next] = rankRoundRobin(hosts, free);
      hosts.find((h) => h.id === next.id)!.turn = next.nextTurn;
      got[next.id] = (got[next.id] ?? 0) + 1;
    }
    return got;
  }

  it("wechselt reihum", () => {
    expect(assign([{ id: "a", weight: 1, turn: 0 }, { id: "b", weight: 1, turn: 0 }, { id: "c", weight: 1, turn: 0 }], 9)).toEqual({ a: 3, b: 3, c: 3 });
  });

  it("verteilt nach Gewichtung", () => {
    expect(assign([{ id: "a", weight: 3, turn: 0 }, { id: "b", weight: 1, turn: 0 }], 40)).toEqual({ a: 30, b: 10 });
  });

  it("überhäuft weder neue Leute noch Rückkehrer aus dem Urlaub", () => {
    const hosts = [{ id: "a", weight: 1, turn: 0 }, { id: "b", weight: 1, turn: 0 }];
    assign(hosts, 100, ["a"]); // b ist im Urlaub
    hosts.push({ id: "neu", weight: 1, turn: 0 });
    expect(assign(hosts, 30)).toEqual({ a: 10, b: 10, neu: 10 });
  });

  it("berücksichtigt nur, wer zur Zeit frei ist", () => {
    expect(rankRoundRobin([{ id: "a", weight: 1, turn: 0 }, { id: "b", weight: 1, turn: 5 }], ["b"]).map((h) => h.id)).toEqual(["b"]);
  });
});

describe("Teams", () => {
  const base = {
    durationMin: 60,
    stepMin: 60,
    rangeStart: monday,
    rangeEnd: nextDay,
    now,
  };

  it("Kollektiv: optionaler Gastgeber blockiert nicht, wird aber eingeladen wenn frei", () => {
    const slots = computeSlots({
      ...base,
      mode: "COLLECTIVE",
      hosts: [
        { id: "a", timeZone: "Europe/Berlin", weekly, busy: [] },
        {
          id: "b",
          required: false,
          timeZone: "Europe/Berlin",
          weekly,
          busy: [{ start: new Date("2026-12-07T08:00:00Z"), end: new Date("2026-12-07T09:00:00Z") }],
        },
      ],
    });
    expect(slots).toHaveLength(3);
    expect(slots[0].hostIds).toEqual(["a"]);
    expect(slots[1].hostIds).toEqual(["a", "b"]);
  });

  it("Gastgeber in verschiedenen Zeitzonen", () => {
    const slots = computeSlots({
      ...base,
      mode: "COLLECTIVE",
      hosts: [
        { id: "berlin", timeZone: "Europe/Berlin", weekly, busy: [] }, // 08-11 UTC
        { id: "london", timeZone: "Europe/London", weekly, busy: [] }, // 09-12 UTC
      ],
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual([
      "2026-12-07T09:00:00.000Z",
      "2026-12-07T10:00:00.000Z",
    ]);
  });
});

describe("fullPeriods", () => {
  const at = (iso: string) => Date.parse(iso);
  const iso = (full: { start: Date; end: Date }[]) => full.map((f) => [f.start.toISOString(), f.end.toISOString()]);

  it("zählt Tage in der Zeitzone des Gastgebers, auch bei der Zeitumstellung", () => {
    // 23:30 Uhr Weltzeit am Samstag ist in Berlin schon Sonntag, der 28. März 2027, mit 23 Stunden
    const starts = [at("2027-03-27T23:30:00Z"), at("2027-03-28T10:00:00Z")];
    expect(iso(fullPeriods(starts, { maxPerDay: 2 }, "Europe/Berlin"))).toEqual([["2027-03-27T23:00:00.000Z", "2027-03-28T22:00:00.000Z"]]);
    expect(fullPeriods(starts, { maxPerDay: 2 }, "UTC")).toEqual([]);
  });

  it("zählt Wochen von Montag bis Sonntag, auch über den Jahreswechsel", () => {
    const starts = [at("2026-12-28T10:00:00Z"), at("2027-01-03T10:00:00Z")];
    expect(iso(fullPeriods(starts, { maxPerWeek: 2 }, "UTC"))).toEqual([["2026-12-28T00:00:00.000Z", "2027-01-04T00:00:00.000Z"]]);
    expect(fullPeriods([...starts, at("2027-01-04T10:00:00Z")], { maxPerDay: null, maxPerWeek: 3 }, "UTC")).toEqual([]);
  });

  it("nimmt volle Tage aus den freien Zeiten", () => {
    const all = [{ start: "10:00", end: "11:00" }];
    const slots = computeSlots({
      mode: "SINGLE",
      durationMin: 60,
      stepMin: 60,
      rangeStart: monday,
      rangeEnd: new Date("2026-12-10T00:00:00Z"),
      now,
      hosts: [{ id: "a", timeZone: "UTC", weekly: { "1": all, "2": all, "3": all }, busy: [], full: fullPeriods([at("2026-12-08T15:00:00Z")], { maxPerDay: 1 }, "UTC") }],
    });
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2026-12-07T10:00:00.000Z", "2026-12-09T10:00:00.000Z"]);
  });
});
