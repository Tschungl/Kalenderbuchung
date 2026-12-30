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

describe("KI-Assistent", () => {
  const on = (hours: unknown, more = {}) => ({ neg_enabled: "on", neg_hours: JSON.stringify(hours), ...more });

  it("merkt sich mehrere Zeiten am Tag und was freigegeben werden muss", () => {
    const hours = { "1": [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "18:00" }] };
    expect(parse(on({ ...hours, "2": [] }, { neg_approval: "outside" })).negotiation).toMatchObject({ enabled: true, hours, approval: "outside" });
    expect(parse(on({})).negotiation).toMatchObject({ hours: {}, approval: "always" });
  });

  it("meldet Zeiten, die sich überschneiden oder verdreht sind", () => {
    expect(error(on({ "1": [{ start: "08:00", end: "12:00" }, { start: "11:00", end: "18:00" }] }))).toBe("KI-Assistent, Montag: Die Zeiten überschneiden sich.");
    expect(error(on({ "3": [{ start: "18:00", end: "12:00" }] }))).toContain("KI-Assistent, Mittwoch");
  });
});

describe("Gruppen", () => {
  const group = { kind: "group", seats: "8", showSeats: "on" };

  it("haben mindestens zwei Plätze, ohne Angabe bleibt es bei einem Kunden", () => {
    expect(parse(group)).toMatchObject({ seats: 8, showSeats: true });
    expect(parse({ kind: "group", seats: "500" })).toMatchObject({ seats: 500, showSeats: false });
    // Die Zahl aus dem ausgeblendeten Feld zählt nicht
    expect(parse()).toMatchObject({ seats: 1, showSeats: true });
    expect(parse({ kind: "single", seats: "8" })).toMatchObject({ seats: 1, showSeats: true });
    expect(parse({ seats: "8" }).seats).toBe(1);
    for (const seats of ["1", "0", "-3", "501", "2.5", "viele", ""]) expect(error({ kind: "group", seats }), seats).toContain("zwischen 2 und 500 Plätze");
    expect(error({ kind: "group" })).toContain("zwischen 2 und 500 Plätze");
  });

  it("lassen niemanden die Person aussuchen, das geht nur reihum im Team", () => {
    const team = { hostChoice: "on", mode: "ROUND_ROBIN", hostIds: ["u1", "u2"] };
    expect(parse(team).hostChoice).toBe(true);
    expect([{ ...team, ...group }, { ...team, mode: "COLLECTIVE" }, { ...team, mode: "SINGLE" }, { mode: "ROUND_ROBIN" }].map((form) => parse(form).hostChoice)).toEqual([false, false, false, false]);
  });

  it("kennen weder Bestätigung noch wählbare Dauer noch den Assistenten", () => {
    const wishes = { requiresConfirmation: "on", chooseDuration: "on", moreDurations: ["60"], neg_enabled: "on", neg_instructions: "Nur vormittags", intake_mode: "chat" };
    expect(parse(wishes)).toMatchObject({ requiresConfirmation: true, moreDurations: [60], negotiation: { enabled: true }, intake: { mode: "chat" } });
    expect(parse({ ...wishes, ...group })).toMatchObject({ requiresConfirmation: false, moreDurations: [], negotiation: { enabled: false, instructions: "Nur vormittags" }, intake: { mode: "form" } });
    // Auch ein halb ausgefülltes Feld aus einem ausgeblendeten Abschnitt hält niemanden auf
    expect(parse({ ...group, chooseDuration: "on", neg_enabled: "on", neg_hours: '{"1":[{"start":"20:00","end":"08:00"}]}' }).seats).toBe(8);
  });

  it("lassen nur so viele mitbringen, wie Platz ist", () => {
    expect(parse({ ...group, seats: "3", maxGuests: "10" }).maxGuests).toBe(2);
    expect(parse({ ...group, maxGuests: "5" }).maxGuests).toBe(5);
    expect(parse({ maxGuests: "10" }).maxGuests).toBe(10);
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

describe("Nach der Buchung", () => {
  const message = { followUp_enabled: "on", followUp_afterMin: "180", followUp_subject: " Danke ", followUp_text: "Bis bald", followUp_to: "asked" };

  it("übernimmt Hinweise, Weiterleitung und Nachricht", () => {
    expect(parse({ customerNote: "  Klingel im Hof \n", redirectUrl: " https://www.firma.de/danke?von=termin " })).toMatchObject({ customerNote: "Klingel im Hof", redirectUrl: "https://www.firma.de/danke?von=termin" });
    expect(parse()).toMatchObject({ customerNote: null, redirectUrl: null, followUp: { enabled: false, askFirst: true } });
    expect(parse({ ...message, followUp_linkLabel: "Bewerten", followUp_linkUrl: "https://bewerten.de/x" }).followUp).toEqual({
      enabled: true, afterMin: 180, subject: "Danke", text: "Bis bald", linkLabel: "Bewerten", linkUrl: "https://bewerten.de/x", askFirst: true,
    });
  });

  it("fragt nach Zustimmung, solange nicht ausdrücklich alle gewählt sind", () => {
    expect(parse({ ...message, followUp_to: "all" }).followUp.askFirst).toBe(false);
    for (const to of ["", "ALL", "x"]) expect(parse({ ...message, followUp_to: to }).followUp.askFirst).toBe(true);
    expect(parse({ ...message, followUp_afterMin: "7" }).followUp.afterMin).toBe(1440);
  });

  it("lehnt unvollständige Nachrichten und andere als Webadressen ab, aber nur, wenn sie gelten", () => {
    for (const redirectUrl of ["firma.de", "javascript:alert(1)", "https://localhost/x", "ftp://firma.de"]) expect(error({ redirectUrl })).toContain("vollständige Adresse");
    expect(error({ ...message, followUp_text: " " })).toContain("Betreff und einen Text");
    expect(error({ ...message, followUp_linkLabel: "Bewerten" })).toContain("Beschriftung und einen Link");
    expect(error({ ...message, followUp_linkUrl: "https://bewerten.de/x" })).toContain("Beschriftung und einen Link");
    expect(error({ ...message, followUp_linkLabel: "Bewerten", followUp_linkUrl: "javascript:alert(1)" })).toContain("vollständige Adresse");
    // Ausgeschaltet bleibt ein Entwurf erhalten
    expect(parse({ followUp_text: "Entwurf", followUp_linkUrl: "https:/" }).followUp).toMatchObject({ enabled: false, text: "Entwurf", linkUrl: "" });
  });
});

it("übersteht jede unsinnige Angabe aus dem Browser", () => {
  const values = ["", " ", "\0", "-1", "1e308", "NaN", "null", "[]", "[[]]", '{"__proto__":{"enabled":true}}', '{"enabled":true,"weekly":{"1":[null]}}', '{"enabled":true,"weekly":{"1":[{"start":[],"end":{}}]}}', '{"enabled":true,"weekly":"x"}', "9999-12-31", "0000-00-00", "x".repeat(70_000)];
  const chosen = { chooseDuration: "on", moreDurations: "60", period: "fixed", bookableFrom: today, bookableUntil: today, hours: "{}", redirectUrl: "", customerNote: "", followUp_enabled: "on", followUp_afterMin: "60", followUp_subject: "S", followUp_text: "T", followUp_linkLabel: "", followUp_linkUrl: "", followUp_to: "" };
  for (const field of ["durationMin", "maxDaysAhead", ...Object.keys(chosen)]) {
    for (const value of values) {
      try {
        const { hours, moreDurations, bookableFrom, bookableUntil, redirectUrl, followUp } = parse({ ...chosen, [field]: value });
        expect(redirectUrl ?? "https://").toMatch(/^https?:\/\//);
        expect(followUp.linkUrl || "https://").toMatch(/^https?:\/\//);
        expect(followUp.subject.length <= 150 && followUp.text.length <= 3000 && followUp.afterMin >= 60).toBe(true);
        expect(moreDurations.every((n) => Number.isInteger(n) && n >= 5 && n <= 600)).toBe(true);
        expect([bookableFrom, bookableUntil].every((day) => day === null || isDay(day))).toBe(true);
        expect(JSON.stringify(hours.weekly)).toMatch(/^\{("[1-7]":\[(\{"start":"\d\d:\d\d","end":"\d\d:\d\d"\},?)+\],?)+\}$/);
      } catch (err) {
        expect(err instanceof UserError || err instanceof ZodError, `${field}: ${value.slice(0, 50)}: ${err}`).toBe(true);
      }
    }
  }
});
