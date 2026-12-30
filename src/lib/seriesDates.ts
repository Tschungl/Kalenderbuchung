import { addDays } from "@/lib/calendarGrid";
import { dayInZone, formatTime, instantInZone } from "@/lib/zone";

/** So viele Termine lassen sich höchstens auf einmal eintragen, bei wöchentlichen ein halbes Jahr */
export const MAX_SERIES = 26;

/** Termine im Abstand von `weeks` Wochen, immer zur selben Ortszeit, auch über die Zeitumstellung hinweg */
export function seriesDates(start: number, weeks: number, count: number, timeZone: string): number[] {
  const day = dayInZone(start, timeZone);
  const time = formatTime(start, timeZone);
  return Array.from({ length: count }, (_, i) => (i ? instantInZone(addDays(day, i * 7 * weeks), time, timeZone) : start));
}
