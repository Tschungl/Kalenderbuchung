/**
 * Verfügbarkeits-Engine.
 *
 * Reine Funktionen ohne Datenbank- oder Google-Zugriff, damit sie gut testbar sind
 * und später auch vom KI-Verhandlungs-Agenten genutzt werden können.
 */
import { fromZonedTime } from "date-fns-tz";
import { dateFormat } from "@/lib/format";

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
  /** Nur für Round Robin: optional, Pflicht-Gastgeber bei Kollektiv */
  required?: boolean;
};

export type SchedulingMode = "SINGLE" | "COLLECTIVE" | "ROUND_ROBIN";

export type SlotQuery = {
  hosts: HostAvailabilityInput[];
  mode: SchedulingMode;
  durationMin: number;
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

function addDaysToDateString(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isoWeekday(date: string): "1" | "2" | "3" | "4" | "5" | "6" | "7" {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sonntag
  return String(day === 0 ? 7 : day) as "1";
}

function dateInZone(instant: Date, timeZone: string): string {
  // en-CA liefert YYYY-MM-DD
  return dateFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/** Arbeitszeiten eines Gastgebers als absolute Intervalle im gewünschten Zeitraum. */
export function workingIntervals(
  host: Pick<HostAvailabilityInput, "timeZone" | "weekly" | "overrides">,
  rangeStart: Date,
  rangeEnd: Date,
): Interval[] {
  const result: Interval[] = [];
  const overrides = new Map((host.overrides ?? []).map((o) => [o.date, o.intervals]));
  let date = addDaysToDateString(dateInZone(rangeStart, host.timeZone), -1);
  const lastDate = addDaysToDateString(dateInZone(rangeEnd, host.timeZone), 1);

  while (date <= lastDate) {
    const ranges = overrides.get(date) ?? host.weekly[isoWeekday(date)] ?? [];
    for (const r of ranges) {
      const start = fromZonedTime(`${date}T${r.start}:00`, host.timeZone);
      // Später als 23:59 lässt sich nicht eingeben, gemeint ist das Ende des Tages
      const end = r.end === "23:59" ? fromZonedTime(`${addDaysToDateString(date, 1)}T00:00:00`, host.timeZone) : fromZonedTime(`${date}T${r.end}:00`, host.timeZone);
      if (end > start && end > rangeStart && start < rangeEnd) {
        result.push({ start, end });
      }
    }
    date = addDaysToDateString(date, 1);
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime());
}

type Span = [start: number, end: number];

const toSpan = (i: Interval): Span => [i.start.getTime(), i.end.getTime()];

/** Sortiert und verschmilzt Zeiträume, die sich überlappen oder berühren, damit ein Durchlauf genügt. */
function mergeSpans(spans: Span[]): Span[] {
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

/** Berechnet buchbare Slots für einen Meeting-Typ. */
export function computeSlots(q: SlotQuery): Slot[] {
  const now = q.now ?? new Date();
  const stepMs = Math.max(5, q.stepMin ?? 15) * MIN;
  const durationMs = q.durationMin * MIN;

  const earliest = Math.max(q.rangeStart.getTime(), now.getTime() + (q.minNoticeMin ?? 0) * MIN);
  const latest = Math.min(q.rangeEnd.getTime(), now.getTime() + (q.maxDaysAhead ?? 60) * DAY);
  if (latest <= earliest || q.hosts.length === 0) return [];

  const hosts = (q.mode === "SINGLE" ? q.hosts.slice(0, 1) : q.hosts).map((h) => {
    const windows = workingIntervals(h, new Date(earliest), new Date(latest)).map(toSpan);
    return { id: h.id, required: q.mode === "COLLECTIVE" && h.required !== false, windows, isFree: freeChecker(windows, h.busy, q) };
  });
  // Müssen alle dabei sein, beginnt das Raster mit der gemeinsamen Arbeitszeit, sonst hat jeder sein eigenes
  const required = hosts.filter((h) => h.required).map((h) => h.windows);
  const windows = required.length ? required.reduce(intersectSpans) : hosts.flatMap((h) => h.windows);

  const slots: Slot[] = [];
  for (const t of candidateStarts(windows, earliest, latest, stepMs, durationMs)) {
    const hostIds: string[] = [];
    let blocked = false;
    for (const h of hosts) {
      if (h.isFree(t, t + durationMs)) hostIds.push(h.id);
      else if (h.required) {
        blocked = true;
        break;
      }
    }
    if (!blocked && hostIds.length > 0) slots.push({ start: new Date(t), end: new Date(t + durationMs), hostIds });
  }
  return slots;
}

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
