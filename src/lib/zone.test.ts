import { fromZonedTime } from "date-fns-tz";
import { describe, expect, it } from "vitest";
import { dayInZone, formatTime, hourInZone, instantInZone } from "./zone";

/** Auch Zonen mit halben und Viertelstunden, halbstündiger Sommerzeit und Umstellung an ungewöhnlichen Tagen */
const ZONES = [
  "Europe/Berlin", "Europe/London", "America/New_York", "America/St_Johns", "America/Santiago", "Asia/Kolkata", "Asia/Kathmandu",
  "Asia/Tehran", "Australia/Lord_Howe", "Africa/Casablanca", "Pacific/Apia", "Pacific/Chatham", "Africa/Cairo", "UTC",
];
const START = Date.parse("2026-01-01T00:00:00Z");
const YEAR = 366 * 86_400_000;

/** Zeitpunkte im Abstand von etwa 11 Stunden über das ganze Jahr, dazu jede Viertelstunde rund um die Umstellungen in Berlin */
function* moments() {
  for (let ms = START; ms < START + YEAR; ms += 39_900_000) yield ms;
  for (const change of ["2026-03-29T01:00:00Z", "2026-10-25T01:00:00Z"]) for (let i = -16; i <= 16; i++) yield Date.parse(change) + i * 900_000;
}

/** Ortszeiten im Abstand von zehn Minuten rund um jede Umstellung einer Zeitzone */
function* changes(timeZone: string) {
  const local = (ms: number) => Date.parse(`${dayInZone(ms, timeZone)}T${formatTime(ms, timeZone)}Z`);
  for (let ms = START; ms < START + YEAR; ms += 3_600_000) {
    if (local(ms + 3_600_000) - local(ms) !== 3_600_000) for (let i = -12; i <= 24; i++) yield local(ms) + i * 600_000;
  }
}

describe("Zeitzonen-Rechnung", () => {
  it("liefert dieselben Tage und Uhrzeiten wie Intl", () => {
    for (const timeZone of ZONES) {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      const time = new Intl.DateTimeFormat("de-DE", { timeZone, hour: "2-digit", minute: "2-digit" });
      for (const ms of moments()) {
        expect(`${timeZone} ${dayInZone(ms, timeZone)} ${formatTime(ms, timeZone)}`).toBe(`${timeZone} ${day.format(ms)} ${time.format(ms)}`);
        expect(hourInZone(ms, timeZone)).toBe(Number(time.format(ms).slice(0, 2)));
      }
    }
  });

  it("findet zu Tag und Uhrzeit den Zeitpunkt, auch bei der Zeitumstellung", () => {
    const special = { zweimal: 0, nie: 0 };
    for (const timeZone of ZONES) {
      const shown = (ms: number) => `${dayInZone(ms, timeZone)}T${formatTime(ms, timeZone)}`;
      // Alle Abstände zur Weltzeit, die in diesem Jahr vorkommen, vom größten zum kleinsten
      const offsets = [...new Set([...moments()].map((ms) => Date.parse(`${shown(ms)}Z`) - Math.floor(ms / 60_000) * 60_000))].sort((a, b) => b - a);
      for (const ms of [...moments(), ...changes(timeZone)]) {
        const wanted = new Date(ms).toISOString().slice(0, 16);
        const local = Date.parse(`${wanted}Z`);
        const [day, time] = wanted.split("T");
        const found = instantInZone(day, time, timeZone);
        const possible = offsets.map((offset) => local - offset).filter((at) => shown(at) === wanted);
        const label = `${timeZone} ${wanted} ${new Date(found).toISOString()}`;
        if (possible.length === 1) expect(label).toBe(`${timeZone} ${wanted} ${fromZonedTime(`${wanted}:00`, timeZone).toISOString()}`);
        // Größerer Abstand = früher. Zweimal gibt es eine Uhrzeit, wenn die Uhr zurückgestellt wird.
        if (possible.length) expect(label).toBe(`${timeZone} ${wanted} ${new Date(possible[0]).toISOString()}`);
        else expect(shown(found) > wanted && shown(found - 3_600_000) < wanted, label).toBe(true);
        if (possible.length > 1) special.zweimal++;
        if (!possible.length) special.nie++;
      }
    }
    expect(special.zweimal).toBeGreaterThan(20);
    expect(special.nie).toBeGreaterThan(20);
  });

  it("der Tag beginnt auch dann richtig, wenn um Mitternacht die Uhr vorgestellt wird", () => {
    // In Chile folgt am 6. September 2026 auf 23:59 Uhr gleich 1:00 Uhr
    const start = instantInZone("2026-09-06", "00:00", "America/Santiago");
    expect([dayInZone(start, "America/Santiago"), formatTime(start, "America/Santiago")]).toEqual(["2026-09-06", "01:00"]);
    expect([dayInZone(start - 60_000, "America/Santiago"), formatTime(start - 60_000, "America/Santiago")]).toEqual(["2026-09-05", "23:59"]);
  });

  it("meldet unbekannte Zeitzonen", () => {
    expect(() => dayInZone(START, "Mars/Olympus")).toThrow(RangeError);
  });
});
