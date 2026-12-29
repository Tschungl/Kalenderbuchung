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

  it("findet zu Tag und Uhrzeit denselben Zeitpunkt wie date-fns-tz", () => {
    for (const timeZone of ZONES) {
      for (const ms of moments()) {
        const [day, time] = new Date(ms).toISOString().split("T");
        const at = time.slice(0, 5);
        expect(`${timeZone} ${day} ${at} ${new Date(instantInZone(day, at, timeZone)).toISOString()}`).toBe(
          `${timeZone} ${day} ${at} ${fromZonedTime(`${day}T${at}:00`, timeZone).toISOString()}`,
        );
      }
    }
  });

  it("meldet unbekannte Zeitzonen", () => {
    expect(() => dayInZone(START, "Mars/Olympus")).toThrow(RangeError);
  });
});
