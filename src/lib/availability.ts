/**
 * Verfügbarkeits-Engine.
 *
 * Reine Funktionen ohne Datenbank- oder Google-Zugriff, damit sie gut testbar sind
 * und später auch vom KI-Verhandlungs-Agenten genutzt werden können.
 */
import { fromZonedTime } from "date-fns-tz";
import { dateFormat } from "@/lib/format";

export type Interval = { start: Date; end: Date };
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
  busy: Interval[];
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
      const end = fromZonedTime(`${date}T${r.end}:00`, host.timeZone);
      if (end > start && end > rangeStart && start < rangeEnd) {
        result.push({ start, end });
      }
    }
    date = addDaysToDateString(date, 1);
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime());
}

type Span = [start: number, end: number];

/** Sortiert und verschmilzt überlappende Intervalle, damit ein Durchlauf genügt. */
function mergeSpans(intervals: Interval[]): Span[] {
  const spans = intervals
    .map((i): Span => [i.start.getTime(), i.end.getTime()])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  const merged: Span[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push(s);
  }
  return merged;
}

/**
 * Prüft aufsteigende Startzeiten gegen Arbeits- und Belegt-Zeiten. Der Zeiger auf die
 * Belegt-Zeiten läuft nur vorwärts, statt für jeden Slot alle Termine neu zu prüfen.
 */
function freeChecker(host: HostAvailabilityInput, from: Date, to: Date, bufferBefore: number, bufferAfter: number) {
  const working = workingIntervals(host, from, to).map((w): Span => [w.start.getTime(), w.end.getTime()]);
  const busy = mergeSpans(host.busy);
  let firstWorking = 0;
  let nextBusy = 0;
  return (start: number, end: number) => {
    while (firstWorking < working.length && working[firstWorking][1] <= start) firstWorking++;
    let inside = false;
    for (let i = firstWorking; i < working.length && working[i][0] <= start; i++) {
      if (end <= working[i][1]) {
        inside = true;
        break;
      }
    }
    if (!inside) return false;
    while (nextBusy < busy.length && busy[nextBusy][1] <= start - bufferBefore) nextBusy++;
    return nextBusy >= busy.length || busy[nextBusy][0] >= end + bufferAfter;
  };
}

/** Berechnet buchbare Slots für einen Meeting-Typ. */
export function computeSlots(q: SlotQuery): Slot[] {
  const now = q.now ?? new Date();
  const stepMs = Math.max(5, q.stepMin ?? 15) * MIN;
  const durationMs = q.durationMin * MIN;

  const earliest = Math.max(q.rangeStart.getTime(), now.getTime() + (q.minNoticeMin ?? 0) * MIN);
  const latest = Math.min(q.rangeEnd.getTime(), now.getTime() + (q.maxDaysAhead ?? 60) * DAY);
  if (latest <= earliest || q.hosts.length === 0) return [];

  const hosts = (q.mode === "SINGLE" ? q.hosts.slice(0, 1) : q.hosts).map((h) => ({
    id: h.id,
    required: q.mode === "COLLECTIVE" && h.required !== false,
    isFree: freeChecker(h, new Date(earliest), new Date(latest), (q.bufferBeforeMin ?? 0) * MIN, (q.bufferAfterMin ?? 0) * MIN),
  }));

  const slots: Slot[] = [];
  // Startzeiten am Raster ausrichten (z.B. :00, :15, :30, :45)
  for (let t = Math.ceil(earliest / stepMs) * stepMs; t + durationMs <= latest; t += stepMs) {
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

/**
 * Round Robin: wählt aus den freien Gastgebern den mit der geringsten
 * gewichteten Anzahl bisheriger Buchungen.
 */
export function pickRoundRobinHost(
  candidates: { id: string; weight: number; bookingCount: number }[],
): string | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort(
    (a, b) =>
      a.bookingCount / Math.max(1, a.weight) - b.bookingCount / Math.max(1, b.weight) ||
      a.id.localeCompare(b.id),
  );
  return sorted[0].id;
}
