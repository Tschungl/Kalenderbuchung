/**
 * Verfügbarkeits-Engine.
 *
 * Reine Funktionen ohne Datenbank- oder Google-Zugriff, damit sie gut testbar sind
 * und später auch vom KI-Verhandlungs-Agenten genutzt werden können.
 */
import { addDays, isoWeekday, mondayOf } from "@/lib/calendarGrid";
import { dayInZone, instantInZone } from "@/lib/zone";

export type Interval = { start: Date; end: Date };
/** Belegte Zeit. Eigene Buchungen bringen die Pufferzeiten ihres Meeting-Typs mit. */
export type BusyInterval = Interval & { bufferBeforeMin?: number; bufferAfterMin?: number };
export type TimeRange = { start: string; end: string }; // "HH:mm"
/** Schlüssel "1".."7" = Montag..Sonntag */
export type WeeklyHours = Partial<Record<"1" | "2" | "3" | "4" | "5" | "6" | "7", TimeRange[]>>;
export type DateOverride = { date: string; intervals: TimeRange[] }; // date = "YYYY-MM-DD"

export type HostAvailabilityInput = {
  id: string;
  timeZone: string;
  weekly: WeeklyHours;
  overrides?: DateOverride[];
  /** Belegte Zeiten (Google freeBusy + bestehende Buchungen) */
  busy: BusyInterval[];
  /** Tage und Wochen, in denen wegen eines Limits kein weiterer Termin beginnen darf */
  full?: Interval[];
  /** Nur für Round Robin: optional, Pflicht-Gastgeber bei Kollektiv */
  required?: boolean;
};

export type SchedulingMode = "SINGLE" | "COLLECTIVE" | "ROUND_ROBIN";

export type SlotQuery = {
  hosts: HostAvailabilityInput[];
  mode: SchedulingMode;
  durationMin: number;
  /** Längere Termine, die auch zur Wahl stehen, aufsteigend. Zu jeder Zeit zählt `longer`, wie viele davon passen. */
  longerMin?: number[];
  /** Zählt auch für jeden Gastgeber einzeln, wie viele davon passen (siehe Start.fits) */
  perHost?: boolean;
  /** Wochenzeiten des Meeting-Typs. Gebucht wird nur, wo auch die Gastgeber Zeit haben. */
  hours?: { timeZone: string; weekly: WeeklyHours };
  bufferBeforeMin?: number;
  bufferAfterMin?: number;
  minNoticeMin?: number;
  maxDaysAhead?: number;
  stepMin?: number;
  rangeStart: Date;
  rangeEnd: Date;
  now?: Date;
};

export type Slot = { start: Date; end: Date; hostIds: string[] };

/** Rund um die Uhr */
export const ALWAYS: WeeklyHours = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, [{ start: "00:00", end: "23:59" }]]));

export const DEFAULT_WEEKLY: WeeklyHours = {
  "1": [{ start: "09:00", end: "17:00" }],
  "2": [{ start: "09:00", end: "17:00" }],
  "3": [{ start: "09:00", end: "17:00" }],
  "4": [{ start: "09:00", end: "17:00" }],
  "5": [{ start: "09:00", end: "17:00" }],
};

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Obergrenzen eines Meeting-Typs. Danach richtet sich, wie weit neben einem Zeitraum noch gesucht werden muss. */
export const MAX_DURATION_MIN = 600;
export const MAX_BUFFER_MIN = 240;
/** Was jetzt noch läuft oder erst kommt, hat frühestens hier begonnen. Mit dieser Grenze muss die Datenbank keine alten Termine durchsehen. */
export const earliestStart = (now: Date) => new Date(now.getTime() - MAX_DURATION_MIN * MIN);

export type Span = [start: number, end: number];

const toSpan = (i: Interval): Span => [i.start.getTime(), i.end.getTime()];

/** Arbeitszeiten eines Gastgebers im gewünschten Zeitraum, aufsteigend, in ms seit 1970. */
export function workingSpans(host: Pick<HostAvailabilityInput, "timeZone" | "weekly" | "overrides">, from: number, to: number): Span[] {
  const result: Span[] = [];
  const overrides = new Map((host.overrides ?? []).map((o) => [o.date, o.intervals]));
  let date = addDays(dayInZone(from, host.timeZone), -1);
  const lastDate = addDays(dayInZone(to, host.timeZone), 1);

  while (date <= lastDate) {
    for (const r of overrides.get(date) ?? host.weekly[isoWeekday(date)] ?? []) {
      const start = instantInZone(date, r.start, host.timeZone);
      // Später als 23:59 lässt sich nicht eingeben, gemeint ist das Ende des Tages
      const end = r.end === "23:59" ? instantInZone(addDays(date, 1), "00:00", host.timeZone) : instantInZone(date, r.end, host.timeZone);
      if (end > start && end > from && start < to) result.push([start, end]);
    }
    date = addDays(date, 1);
  }
  return result.sort((a, b) => a[0] - b[0]);
}

/** Sortiert und verschmilzt Zeiträume, die sich überlappen oder berühren, damit ein Durchlauf genügt. */
export function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** Gemeinsame Zeiträume zweier sortierter Listen */
function intersectSpans(a: Span[], b: Span[]): Span[] {
  const result: Span[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    const start = Math.max(a[i][0], b[j][0]);
    const end = Math.min(a[i][1], b[j][1]);
    if (end > start) result.push([start, end]);
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return result;
}

type Buffers = { bufferBeforeMin?: number; bufferAfterMin?: number };

/**
 * Zeiten, mit denen sich ein neuer Termin nicht überschneiden darf. Zwischen zwei Terminen zählt
 * der größere der beiden Puffer: beim früheren der danach, beim späteren der davor.
 */
function blockedSpans(busy: BusyInterval[], own: Buffers): Span[] {
  return busy
    .filter((b) => b.end > b.start)
    .map((b): Span => [
      b.start.getTime() - Math.max(own.bufferAfterMin ?? 0, b.bufferBeforeMin ?? 0) * MIN,
      b.end.getTime() + Math.max(own.bufferBeforeMin ?? 0, b.bufferAfterMin ?? 0) * MIN,
    ]);
}

/** Überschneidet sich ein Termin (mit seinen Pufferzeiten) mit einer belegten Zeit? */
export function collides(slot: Interval & Buffers, busy: BusyInterval[]): boolean {
  const [start, end] = toSpan(slot);
  return blockedSpans(busy, slot).some(([from, to]) => from < end && to > start);
}

/**
 * Prüft aufsteigende Startzeiten gegen Arbeits- und Belegt-Zeiten. Die Zeiger laufen nur
 * vorwärts, statt für jeden Slot alle Termine neu zu prüfen.
 */
function freeChecker(windows: Span[], busy: BusyInterval[], own: Buffers) {
  const working = mergeSpans(windows);
  const blocked = mergeSpans(blockedSpans(busy, own));
  let nextWorking = 0;
  let nextBlocked = 0;
  return (start: number, end: number) => {
    while (nextWorking < working.length && working[nextWorking][1] <= start) nextWorking++;
    const window = working[nextWorking];
    if (!window || window[0] > start || window[1] < end) return false;
    while (nextBlocked < blocked.length && blocked[nextBlocked][1] <= start) nextBlocked++;
    return nextBlocked >= blocked.length || blocked[nextBlocked][0] >= end;
  };
}

/** Wie viele Termine höchstens pro Tag und pro Woche beginnen dürfen. Leer = beliebig viele. */
export type Limits = { maxPerDay?: number | null; maxPerWeek?: number | null };

/** Volle Tage und Wochen, wenn zu diesen Zeiten (ms seit 1970) schon Termine beginnen. */
export function fullPeriods(starts: number[], { maxPerDay, maxPerWeek }: Limits, timeZone: string): Interval[] {
  const days = starts.map((start) => dayInZone(start, timeZone));
  const full = (firstDays: string[], max: number | null | undefined, length: number) => {
    if (!max) return [];
    const counts = new Map<string, number>();
    for (const day of firstDays) counts.set(day, (counts.get(day) ?? 0) + 1);
    return [...counts]
      .filter(([, count]) => count >= max)
      .map(([day]) => ({
        start: new Date(instantInZone(day, "00:00", timeZone)),
        end: new Date(instantInZone(addDays(day, length), "00:00", timeZone)),
      }));
  };
  return [...full(days, maxPerDay, 1), ...full(days.map(mondayOf), maxPerWeek, 7)];
}

/** Liegt ein Zeitpunkt in einem vollen Tag oder einer vollen Woche? */
export const isFull = (start: Date, full: Interval[]) => full.some((f) => f.start <= start && start < f.end);

/** Wie isFull für viele aufsteigende Zeitpunkte, in einem Durchlauf */
function fullChecker(full: Interval[]) {
  const spans = mergeSpans(full.map(toSpan));
  let next = 0;
  return (start: number) => {
    while (next < spans.length && spans[next][1] <= start) next++;
    return next < spans.length && spans[next][0] <= start;
  };
}

/** Passt eine Zeit in die Verfügbarkeit einer Person? Hier gilt kein Raster für den Beginn. */
export function fitsSchedule(host: Omit<HostAvailabilityInput, "id">, slot: Interval & Buffers): boolean {
  const [start, end] = toSpan(slot);
  return !isFull(slot.start, host.full ?? []) && freeChecker(workingSpans(host, start, end), host.busy, slot)(start, end);
}

/**
 * Mögliche Startzeiten. Das Raster beginnt mit jedem Arbeitszeitfenster. An der Weltzeit ausgerichtet
 * lägen z.B. 45-Minuten-Termine bei Arbeitsbeginn um 9:00 Uhr auf 9:15, 10:00 und 10:45.
 */
function candidateStarts(windows: Span[], earliest: number, latestEnd: number, stepMs: number, durationMs: number): number[] {
  const starts = new Set<number>();
  for (const [from, to] of windows) {
    const skipped = Math.max(0, Math.ceil((earliest - from) / stepMs));
    for (let t = from + skipped * stepMs; t < to && t + durationMs <= latestEnd; t += stepMs) starts.add(t);
  }
  return [...starts].sort((a, b) => a - b);
}

/** Buchbare Startzeit (ms seit 1970) mit den Gastgebern, die dann frei sind, und wie viele der längeren Termine auch noch passen */
export type Start = { start: number; hostIds: string[]; longer: number; /** `longer` für jeden freien Gastgeber einzeln */ fits?: Map<string, number> };

/** Alle buchbaren Startzeiten im Zeitraum, aufsteigend */
export function computeStarts(q: SlotQuery): Start[] {
  const now = q.now ?? new Date();
  const stepMs = Math.max(5, q.stepMin ?? 15) * MIN;
  const durationMs = q.durationMin * MIN;

  const earliest = Math.max(q.rangeStart.getTime(), now.getTime() + (q.minNoticeMin ?? 0) * MIN);
  const latest = Math.min(q.rangeEnd.getTime(), now.getTime() + (q.maxDaysAhead ?? 60) * DAY);
  if (latest <= earliest || q.hosts.length === 0) return [];

  // Angrenzende Fenster bleiben getrennt, weil mit jedem das Raster neu beginnt
  const typeHours = q.hours && workingSpans(q.hours, earliest, latest);
  const hosts = (q.mode === "SINGLE" ? q.hosts.slice(0, 1) : q.hosts).map((h) => {
    const own = workingSpans(h, earliest, latest);
    const windows = typeHours ? intersectSpans(own, typeHours) : own;
    const hasTime = freeChecker(windows, h.busy, q);
    const isFull = fullChecker(h.full ?? []);
    const isFree = (start: number, end: number) => !isFull(start) && hasTime(start, end);
    return { id: h.id, required: q.mode === "COLLECTIVE" && h.required !== false, windows, isFree };
  });
  // Müssen alle dabei sein, beginnt das Raster mit der gemeinsamen Arbeitszeit, sonst hat jeder sein eigenes
  const required = hosts.filter((h) => h.required).map((h) => h.windows);
  const windows = required.length ? required.reduce(intersectSpans) : hosts.flatMap((h) => h.windows);

  const longerMin = q.longerMin ?? [];
  /** Wer Zeit hat. Fehlt jemand, der dabei sein muss, ist es niemand. */
  const freeHosts = (start: number, end: number) => {
    const hostIds: string[] = [];
    for (const h of hosts) {
      if (h.isFree(start, end)) hostIds.push(h.id);
      else if (h.required) return [];
    }
    return hostIds;
  };

  /** Wie viele der längeren Termine passen. Passt eine Länge nicht, passt auch keine größere. */
  const countLonger = (start: number, isFree: (start: number, end: number) => boolean) => {
    let count = 0;
    while (count < longerMin.length && start + longerMin[count] * MIN <= latest && isFree(start, start + longerMin[count] * MIN)) count++;
    return count;
  };

  const starts: Start[] = [];
  for (const start of candidateStarts(windows, earliest, latest, stepMs, durationMs)) {
    const hostIds = freeHosts(start, start + durationMs);
    if (!hostIds.length) continue;
    const longer = countLonger(start, (from, to) => freeHosts(from, to).length > 0);
    const fits = q.perHost ? new Map(hosts.filter((h) => hostIds.includes(h.id)).map((h) => [h.id, countLonger(start, h.isFree)])) : undefined;
    starts.push({ start, hostIds, longer, fits });
  }
  return starts;
}

/** Wie computeStarts, mit Beginn und Ende als Datum. */
export const computeSlots = (q: SlotQuery): Slot[] =>
  computeStarts(q).map(({ start, hostIds }) => ({ start: new Date(start), end: new Date(start + q.durationMin * MIN), hostIds }));

export type RoundRobinHost = {
  id: string;
  /** Höhere Gewichtung bekommt anteilig mehr Termine */
  weight: number;
  /** Bisheriger Stand, wächst mit jedem Termin um 1/Gewichtung */
  turn: number;
};

/**
 * Round Robin: freie Gastgeber in der Reihenfolge, in der sie an der Reihe sind, mit ihrem neuen
 * Stand, falls sie den Termin bekommen.
 *
 * Wer lange weg oder neu im Team ist, hat einen alten Stand. Er zählt höchstens so viel wie der des
 * letzten Termins, sonst bekäme diese Person nach dem Urlaub erst einmal alle Buchungen.
 */
export function rankRoundRobin(hosts: RoundRobinHost[], freeIds: string[]): { id: string; nextTurn: number }[] {
  const share = (h: RoundRobinHost) => 1 / Math.max(1, h.weight);
  const current = Math.max(0, ...hosts.filter((h) => h.turn > 0).map((h) => h.turn - share(h)));
  return hosts
    .filter((h) => freeIds.includes(h.id))
    .map((h) => ({ id: h.id, from: Math.max(h.turn, current), turn: h.turn, share: share(h) }))
    .sort((a, b) => a.from - b.from || a.turn - b.turn || a.id.localeCompare(b.id))
    .map((h) => ({ id: h.id, nextTurn: h.from + h.share }));
}
