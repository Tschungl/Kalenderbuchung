import { describe, expect, it } from "vitest";
import { computeStarts, fitsSchedule, fullPeriods, isFull, type BusyInterval, type HostAvailabilityInput, type SlotQuery, type TimeRange, type WeeklyHours } from "./availability";
import { instantInZone } from "./zone";

/**
 * Rechnet die freien Zeiten ein zweites Mal aus, so einfach wie möglich: Alle fünf Minuten auf die Uhr der Person schauen.
 * Das ist langsam, dafür steckt keine Abkürzung drin, die sich irren kann. Beide Ergebnisse müssen gleich sein, auch bei
 * der Zeitumstellung, über Zeitzonen hinweg und mit Puffern, Limits und eigenen Zeiten des Meeting-Typs.
 */
const CASES = Number(process.env.RANDOM_CASES) || 400;
const SEED = Number(process.env.RANDOM_SEED) || 1;
let seed = SEED * 7919;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const chance = (p: number) => random() < p;
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];

const MIN = 60_000;
const TICK = 5 * MIN;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const ZONES = ["Europe/Berlin", "Europe/London", "America/New_York", "America/Santiago", "Asia/Kolkata", "Pacific/Auckland", "UTC"];
/** Mit Zeitumstellungen (Berlin im Oktober und März, New York im November, Santiago und Auckland im April und September) und Jahreswechsel */
const STARTS = ["2026-10-23", "2027-03-26", "2026-10-30", "2027-04-02", "2027-09-03", "2027-09-24", "2026-12-30", "2027-06-14"];

type Clock = { day: string; time: string; weekday: string };
const formats = new Map(ZONES.map((timeZone) => [timeZone, new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short" })]));
const seen = new Map<string, Clock>();

/** Datum und Uhrzeit, wie sie bei jemandem an der Wand hängen. Nur mit Intl, ohne die Funktionen der App. */
function clock(ms: number, timeZone: string): Clock {
  const key = `${ms} ${timeZone}`;
  let result = seen.get(key);
  if (!result) {
    const part = Object.fromEntries(formats.get(timeZone)!.formatToParts(ms).map((p) => [p.type, p.value]));
    const weekday = String(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(part.weekday) + 1);
    seen.set(key, (result = { day: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}`, weekday }));
  }
  return result;
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Bis zu drei Zeitfenster, manche schließen direkt aneinander an. In den Stunden mit Zeitumstellung nur volle Stunden, sonst ist nicht eindeutig, was gemeint ist. */
function ranges(): TimeRange[] {
  const at = [...new Set(Array.from({ length: pick([0, 2, 2, 2, 4, 4, 6]) }, () => int(0, 287) * 5))].map((m) => (m < 240 || m >= 1380 ? Math.floor(m / 60) * 60 : m));
  const times = [...new Set(at)].sort((a, b) => a - b);
  const result: TimeRange[] = [];
  for (let i = 0; i + 1 < times.length; i += chance(0.4) ? 1 : 2) result.push({ start: hhmm(times[i]), end: hhmm(times[i + 1]) });
  const last = result.at(-1);
  if (last && chance(0.15)) last.end = "23:59";
  return result;
}

const weekly = (): WeeklyHours => Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].filter(() => chance(0.85)).map((day) => [day, ranges()]));
const buffer = () => pick([0, 0, 0, 5, 10, 15, 30, 60, 240]);

function scenario(): SlotQuery & { hosts: HostAvailabilityInput[]; now: Date } {
  const first = Date.parse(`${pick(STARTS)}T00:00:00Z`);
  const rangeStart = first + int(0, 40) * TICK * 3;
  const rangeEnd = rangeStart + int(1, 4 * 96) * TICK * 3;
  const mode = pick(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"] as const);
  const durationMin = pick([5, 15, 20, 30, 45, 60, 90, 120, 600]);
  const busy = (): BusyInterval[] =>
    Array.from({ length: int(0, 8) }, () => {
      const start = first + int(-100, 1200) * TICK;
      const own = chance(0.4) ? { bufferBeforeMin: buffer(), bufferAfterMin: buffer() } : {};
      return { start: new Date(start), end: new Date(start + int(0, 40) * TICK), ...own };
    });
  return {
    mode,
    durationMin,
    longerMin: chance(0.3) ? [durationMin + 15, durationMin + 60, durationMin + 90] : undefined,
    perHost: chance(0.3),
    hours: chance(0.35) ? { timeZone: pick(ZONES), weekly: weekly() } : undefined,
    bufferBeforeMin: buffer(),
    bufferAfterMin: buffer(),
    minNoticeMin: pick([0, 0, 60, 240, 1440]),
    maxDaysAhead: pick([1, 2, 3, 60, Infinity]),
    stepMin: pick([5, 10, 15, 20, 25, 30, 45, 60, 90]),
    rangeStart: new Date(rangeStart),
    rangeEnd: new Date(rangeEnd),
    // Kunden kommen nicht zur vollen Minute
    now: new Date(first - DAY + int(0, 2 * DAY)),
    hosts: Array.from({ length: mode === "SINGLE" ? 1 : int(1, 3) }, (_, i) => ({
      id: `h${i}`,
      timeZone: pick(ZONES),
      weekly: weekly(),
      overrides: chance(0.4) ? [0, 1, 2, 3].filter(() => chance(0.4)).map((n) => ({ date: new Date(first + n * DAY).toISOString().slice(0, 10), intervals: ranges() })) : undefined,
      busy: busy(),
      full: chance(0.2) ? [{ start: new Date(first + int(0, 40) * HOUR), end: new Date(first + int(41, 90) * HOUR) }] : [],
      required: chance(0.7),
    })),
  };
}

/** In welchem Zeitfenster jemand gerade arbeitet. null = gar nicht */
function shift(person: Pick<HostAvailabilityInput, "timeZone" | "weekly" | "overrides">, ms: number): string | null {
  const { day, time, weekday } = clock(ms, person.timeZone);
  const today = person.overrides?.find((o) => o.date === day)?.intervals ?? person.weekly[weekday as "1"] ?? [];
  const index = today.findIndex((r) => r.start <= time && (time < r.end || r.end === "23:59"));
  return index < 0 ? null : `${day}#${index}`;
}

const free = (h: HostAvailabilityInput, q: Pick<SlotQuery, "hours" | "bufferBeforeMin" | "bufferAfterMin">, start: number, end: number) => {
  for (let t = start; t < end; t += TICK) if (!shift(h, t) || (q.hours && !shift(q.hours, t))) return false;
  if (h.full?.some((f) => f.start.getTime() <= start && start < f.end.getTime())) return false;
  return h.busy.every((b) => {
    if (b.end <= b.start) return true;
    const gapBefore = Math.max(q.bufferBeforeMin ?? 0, b.bufferAfterMin ?? 0) * MIN;
    const gapAfter = Math.max(q.bufferAfterMin ?? 0, b.bufferBeforeMin ?? 0) * MIN;
    return start >= b.end.getTime() + gapBefore || end + gapAfter <= b.start.getTime();
  });
};

function simple(q: ReturnType<typeof scenario>) {
  const earliest = Math.max(q.rangeStart.getTime(), q.now.getTime() + q.minNoticeMin! * MIN);
  const latest = Math.min(q.rangeEnd.getTime(), q.now.getTime() + q.maxDaysAhead! * DAY);
  const required = q.mode === "COLLECTIVE" ? q.hosts.filter((h) => h.required) : [];
  const who = (start: number, end: number) => (required.every((h) => free(h, q, start, end)) ? q.hosts.filter((h) => free(h, q, start, end)).map((h) => h.id) : []);
  const lengths = (start: number, fits: (end: number) => boolean) => {
    const missing = (q.longerMin ?? []).findIndex((min) => start + min * MIN > latest || !fits(start + min * MIN));
    return missing < 0 ? (q.longerMin ?? []).length : missing;
  };

  // Das Raster beginnt mit jedem Zeitfenster neu, bei gemeinsamen Terminen mit dem gemeinsamen
  const possible = new Set<number>();
  for (const group of required.length ? [required] : q.hosts.map((h) => [h])) {
    let current: string | null = null;
    let began = 0;
    for (let t = Math.floor(q.rangeStart.getTime() / TICK) * TICK - 2 * DAY; t < latest; t += TICK) {
      const shifts = [...group.map((h) => shift(h, t)), ...(q.hours ? [shift(q.hours, t)] : [])];
      const now = shifts.includes(null) ? null : shifts.join(" ");
      if (now !== current) [current, began] = [now, t];
      if (now && (t - began) % (q.stepMin! * MIN) === 0) possible.add(t);
    }
  }
  return [...possible]
    .sort((a, b) => a - b)
    .filter((start) => start >= earliest && start + q.durationMin * MIN <= latest)
    .map((start) => ({ start, hostIds: who(start, start + q.durationMin * MIN) }))
    .filter(({ hostIds }) => hostIds.length)
    .map(({ start, hostIds }) => ({
      start,
      hostIds,
      longer: lengths(start, (end) => who(start, end).length > 0),
      fits: q.perHost ? new Map(hostIds.map((id) => [id, lengths(start, (end) => free(q.hosts.find((h) => h.id === id)!, q, start, end))])) : undefined,
    }));
}

describe("Freie Zeiten, zweimal gerechnet", () => {
  it("kommen auf beiden Wegen auf dasselbe Ergebnis", () => {
    let found = 0;
    for (let n = 0; n < CASES; n++) {
      const began = seed;
      const q = scenario();
      const expected = simple(q);
      found += expected.length;
      expect(computeStarts(q), `Fall ${n}, Zufallszahl ${began}`).toEqual(expected);
    }
    // Ohne freie Zeiten hätte der Vergleich nichts geprüft
    expect(found).toBeGreaterThan(CASES * 5);
  });

  it("gelten auch für eine einzelne geprüfte Zeit", () => {
    let fits = 0;
    for (let n = 0; n < CASES * 5; n++) {
      const q = scenario();
      const start = q.rangeStart.getTime() + int(0, 600) * TICK;
      const slot = { start: new Date(start), end: new Date(start + q.durationMin * MIN), bufferBeforeMin: q.bufferBeforeMin, bufferAfterMin: q.bufferAfterMin };
      const expected = free(q.hosts[0], { ...q, hours: undefined }, start, slot.end.getTime());
      if (expected) fits++;
      expect(fitsSchedule(q.hosts[0], slot), `Fall ${n}`).toBe(expected);
    }
    expect(fits).toBeGreaterThan(CASES / 4);
  });

  it("volle Tage und Wochen richten sich nach der Uhr vor Ort", () => {
    for (let n = 0; n < CASES; n++) {
      const timeZone = pick(ZONES);
      const first = Date.parse(`${pick(STARTS)}T00:00:00Z`);
      const starts = Array.from({ length: int(0, 14) }, () => first + int(0, 8 * 288) * TICK);
      const limits = { maxPerDay: pick([null, 1, 2, 3]), maxPerWeek: pick([null, 2, 4, 6]) };
      const full = fullPeriods(starts, limits, timeZone);
      const day = (ms: number) => clock(ms, timeZone).day;
      // Die Woche beginnt am Montag
      const week = (ms: number) => new Date(Date.parse(day(ms)) - (Number(clock(ms, timeZone).weekday) - 1) * DAY).toISOString().slice(0, 10);
      for (let i = 0; i < 40; i++) {
        const at = first + int(-288, 9 * 288) * TICK;
        const [sameDay, sameWeek] = [starts.filter((s) => day(s) === day(at)).length, starts.filter((s) => week(s) === week(at)).length];
        const expected = (!!limits.maxPerDay && sameDay >= limits.maxPerDay) || (!!limits.maxPerWeek && sameWeek >= limits.maxPerWeek);
        expect(isFull(new Date(at), full), `${new Date(at).toISOString()} in ${timeZone}`).toBe(expected);
      }
    }
  });

  it("eine eingegebene Uhrzeit steht danach auch auf der Uhr", () => {
    for (let n = 0; n < CASES * 5; n++) {
      const timeZone = pick(ZONES);
      const day = new Date(Date.parse(`${pick(STARTS)}T00:00:00Z`) + int(0, 5) * DAY).toISOString().slice(0, 10);
      const time = hhmm(int(48, 275) * 5);
      const { day: shownDay, time: shownTime } = clock(instantInZone(day, time, timeZone), timeZone);
      expect(`${shownDay} ${shownTime}`).toBe(`${day} ${time}`);
    }
  });
});
