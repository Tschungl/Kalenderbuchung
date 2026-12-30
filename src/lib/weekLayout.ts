import { addDays, isDay, mondayOf } from "@/lib/calendarGrid";
import { formatTime, instantInZone } from "@/lib/zone";

/** Reine Funktionen für die Wochenansicht im Dashboard: welche Woche, welche Stunden und welcher Termin neben welchem steht. */

/** Zeit an einem Tag, in Minuten seit Mitternacht */
export type Block = { start: number; end: number };

const DAY_MIN = 24 * 60;
/** Kürzere Termine sind trotzdem so hoch, sonst wäre ihr Text nicht zu lesen */
export const SHORTEST_MIN = 25;
const bottomOf = (b: Block) => Math.max(b.end, b.start + SHORTEST_MIN);

/** Montag der gewünschten Woche. Unsinn in der Adresszeile führt zur aktuellen Woche. */
export function readWeek(wanted: unknown, today: string): string {
  const day = isDay(wanted) && wanted > "2000-01-10" && wanted < "2100" ? wanted : today;
  return mondayOf(day);
}

/** Uhrzeit als Minuten seit Mitternacht, so wie sie an der Wand hängt */
export function minuteOfDay(ms: number, timeZone: string): number {
  const [hours, minutes] = formatTime(ms, timeZone).split(":").map(Number);
  return hours * 60 + minutes;
}

/** Der Teil eines Zeitraums (ms seit 1970), der auf einen Kalendertag fällt. `null`: keiner. */
export function partOfDay({ start, end }: Block, day: string, timeZone: string): Block | null {
  const [from, to] = [instantInZone(day, "00:00", timeZone), instantInZone(addDays(day, 1), "00:00", timeZone)];
  if (end <= from || start >= to || end <= start) return null;
  return { start: start <= from ? 0 : minuteOfDay(start, timeZone), end: end >= to ? DAY_MIN : minuteOfDay(end, timeZone) };
}

/** Spalte innerhalb des Tages, wenn sich Termine überschneiden */
export type Placed = { lane: number; lanes: number };

/** Stellt Termine nebeneinander, die sich überschneiden. Alle einer solchen Gruppe sind gleich breit. */
export function sideBySide<T extends Block>(blocks: T[]): (T & Placed)[] {
  const placed: (T & Placed)[] = [];
  let group: (T & Placed)[] = [];
  /** Wo jede Spalte der Gruppe gerade endet */
  let lanes: number[] = [];
  const finish = () => {
    for (const b of group) b.lanes = lanes.length;
    placed.push(...group);
    [group, lanes] = [[], []];
  };
  for (const block of [...blocks].sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (lanes.every((end) => end <= block.start)) finish();
    const free = lanes.findIndex((end) => end <= block.start);
    const lane = free < 0 ? lanes.length : free;
    lanes[lane] = bottomOf(block);
    group.push({ ...block, lane, lanes: 1 });
  }
  finish();
  return placed;
}

/** Volle Stunden, die zu sehen sind: 8 bis 18 Uhr und alles, was früher beginnt oder später endet */
export function hoursFor(blocks: Block[]): { from: number; to: number } {
  return {
    from: Math.min(8, ...blocks.map((b) => Math.floor(b.start / 60))),
    to: Math.min(24, Math.max(18, ...blocks.map((b) => Math.ceil(bottomOf(b) / 60)))),
  };
}
