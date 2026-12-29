/**
 * Freie Zeiten, wie der KI-Assistent sie sieht: nach Tagen geordnet und in der Uhrzeit des Kunden. So muss er
 * nichts umrechnen, und auch drei Wochen mit Hunderten freier Zeiten bleiben kurz.
 */
import { z } from "zod";
import { addDays } from "@/lib/calendarGrid";
import { dateFormat } from "@/lib/format";
import { instantSchema } from "@/lib/validation";
import { dayInZone, formatTime, instantInZone } from "@/lib/zone";
import type { ClassifiedSlot, SlotKind } from "./rules";

const MAX_DAYS = 21;
/** Danach hört die Liste am Ende eines Tages auf. Noch mehr Zeiten auf einmal kosten nur und helfen nicht. */
const MAX_TIMES = 800;

const daySchema = z.iso.date();

/** Zeitraum einer Abfrage, beide Tage eingeschlossen. `error` ist ein Text für den Assistenten. */
export function readRange(from: unknown, to: unknown, timeZone: string): { from: Date; to: Date } | { error: string } {
  const first = daySchema.safeParse(from).data;
  const last = daySchema.safeParse(to).data;
  if (!first || !last) return { error: "Datum bitte als YYYY-MM-DD angeben." };
  if (last < first) return { error: "Ende liegt vor dem Anfang." };
  if (last >= addDays(first, MAX_DAYS)) return { error: `Höchstens ${MAX_DAYS} Tage pro Abfrage.` };
  return { from: new Date(instantInZone(first, "00:00", timeZone)), to: new Date(instantInZone(addDays(last, 1), "00:00", timeZone)) };
}

/** Startzeit aus einem Werkzeugaufruf, z.B. „2027-01-11 09:00“ beim Kunden. In älteren Gesprächen steht sie im ISO-Format. */
export function readStart(value: unknown, timeZone: string): Date | null {
  const local = /^(\d{4}-\d\d-\d\d)[ T]((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(String(value));
  if (!local) return instantSchema.safeParse(value).data ?? null;
  const [, day, time] = local;
  return daySchema.safeParse(day).success ? new Date(instantInZone(day, time, timeZone)) : null;
}

/** So nennt der Assistent eine Startzeit in Werkzeugaufrufen */
export const writeStart = (start: Date, timeZone: string) => `${dayInZone(start.getTime(), timeZone)} ${formatTime(start.getTime(), timeZone)}`;

type Day = { date: string; weekday: string } & Partial<Record<SlotKind, string[]>>;

/** Ordnet aufsteigende Zeiten nach Tagen, z.B. { date: "2027-01-11", weekday: "Montag", regular: ["09:00"], approval: ["18:00"] } */
export function timesByDay(slots: ClassifiedSlot[], timeZone: string): { days: Day[]; note?: string } {
  const weekday = dateFormat("de-DE", { weekday: "long", timeZone });
  const days: Day[] = [];
  let count = 0;
  for (const slot of slots) {
    const ms = Date.parse(slot.start);
    const date = dayInZone(ms, timeZone);
    if (days.at(-1)?.date !== date) {
      if (count >= MAX_TIMES) return { days, note: `Ab ${date} gibt es weitere freie Zeiten. Frage diesen Zeitraum bei Bedarf einzeln ab.` };
      days.push({ date, weekday: weekday.format(ms) });
    }
    (days.at(-1)![slot.kind] ??= []).push(formatTime(ms, timeZone));
    count++;
  }
  return days.length ? { days } : { days, note: "In diesem Zeitraum ist nichts frei." };
}
