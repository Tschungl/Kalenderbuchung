/**
 * Rechnen mit Zeitzonen, auch für sehr viele Zeitpunkte. Intl braucht pro Zeitpunkt einige
 * Mikrosekunden. Der Abstand zur Weltzeit ändert sich aber nur bei der Zeitumstellung, deshalb
 * genügt eine Abfrage pro Tag, danach ist es eine Addition.
 */
import { dateFormat } from "@/lib/format";

const DAY_MS = 86_400_000;
const MAX_DAYS = 5000;

/** Pro Zeitzone und Tag (Weltzeit) der Abstand in ms; null = an diesem Tag wird die Uhr umgestellt */
const offsets = new Map<string, Map<number, number | null>>();

function exactOffset(ms: number, timeZone: string): number {
  const options = { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" } as const;
  const part: Record<string, number> = {};
  for (const { type, value } of dateFormat("en-US", options).formatToParts(ms)) part[type] = Number(value);
  return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(ms / 1000) * 1000;
}

/** Abstand zur Weltzeit in ms, östlich positiv */
function offsetAt(ms: number, timeZone: string): number {
  let days = offsets.get(timeZone);
  if (!days || days.size > MAX_DAYS) offsets.set(timeZone, (days = new Map()));
  const day = Math.floor(ms / DAY_MS);
  let offset = days.get(day);
  if (offset === undefined) {
    const start = exactOffset(day * DAY_MS, timeZone);
    offset = start === exactOffset((day + 1) * DAY_MS, timeZone) ? start : null;
    days.set(day, offset);
  }
  return offset ?? exactOffset(ms, timeZone);
}

/** "YYYY-MM-DDTHH:mm:ss.sssZ" mit der Ortszeit statt der Weltzeit */
const localIso = (ms: number, timeZone: string) => new Date(ms + offsetAt(ms, timeZone)).toISOString();

/** Kalendertag "YYYY-MM-DD" */
export const dayInZone = (ms: number, timeZone: string) => localIso(ms, timeZone).slice(0, 10);
/** Uhrzeit "HH:mm" */
export const formatTime = (ms: number, timeZone: string) => localIso(ms, timeZone).slice(11, 16);
export const hourInZone = (ms: number, timeZone: string) => Number(localIso(ms, timeZone).slice(11, 13));

/**
 * Zeitpunkt (ms seit 1970) zu Tag und Uhrzeit in einer Zeitzone, bei der Zeitumstellung nach denselben Regeln wie in
 * Kalendern (RFC 5545): Gibt es eine Uhrzeit zweimal, zählt die erste. Gibt es sie nicht, wird es so viel später, wie die
 * Uhr vorgestellt wird. In Chile oder Ägypten betrifft das Mitternacht und damit den Anfang des Tages.
 */
export function instantInZone(day: string, time: string, timeZone: string): number {
  const local = Date.parse(`${day}T${time}:00Z`);
  const before = offsetAt(local - DAY_MS, timeZone);
  const after = offsetAt(local + DAY_MS, timeZone);
  if (before === after || offsetAt(local - before, timeZone) === before) return local - before;
  return local - (offsetAt(local - after, timeZone) === after ? after : before);
}
