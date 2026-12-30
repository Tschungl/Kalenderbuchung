/**
 * Zahlen für die Statistik. Gezählt wird in der Datenbank, damit die Seite auch bei sehr vielen Buchungen schnell
 * bleibt. Anfragen zählen erst mit, wenn ein Gastgeber zugesagt hat.
 */
import { addDays, addMonths, formatDay, formatMonth, monthOf } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { dateFormat } from "@/lib/format";
import { both, type T } from "@/lib/texts/team";
import type { Locale } from "@/lib/texts/voice";
import { dayInZone, instantInZone } from "@/lib/zone";

export const PERIODS = { "30": both("30 Tage", "30 days"), "84": both("12 Wochen", "12 weeks"), "365": both("12 Monate", "12 months") } as const;
export type PeriodKey = keyof typeof PERIODS;

const DAY_MS = 86_400_000;

/** Zeitraum mit seinen Abschnitten (Tage, Wochen oder Monate). `to` zählt nicht mehr dazu. */
type Section = { from: string; to: string; label: string; title: string };
export type Period = { sections: Section[]; from: string; previous: { from: string; to: string } };

const short = (day: string, locale: Locale) => dateFormat(locale, { day: "numeric", month: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const shortMonth = (month: string, locale: Locale) => dateFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`)).replace(".", "");

/** Teilt den Zeitraum bis einschließlich heute auf und bestimmt den gleich langen Zeitraum davor. */
export function periodUntil(today: string, key: PeriodKey, t: T): Period {
  if (key === "365") {
    const sections = Array.from({ length: 12 }, (_, i) => {
      const month = addMonths(monthOf(today), i - 11);
      return { from: `${month}-01`, to: `${addMonths(month, 1)}-01`, label: shortMonth(month, t.locale), title: formatMonth(month, t.locale) };
    });
    const { from } = sections[0];
    // Der laufende Monat ist noch nicht vorbei, deshalb endet auch der Vergleich im Vorjahr am heutigen Tag
    const days = (Date.parse(today) - Date.parse(from)) / DAY_MS + 1;
    const lastYear = `${addMonths(monthOf(from), -12)}-01`;
    return { sections, from, previous: { from: lastYear, to: addDays(lastYear, days) } };
  }
  const length = key === "84" ? 7 : 1;
  const count = Number(key) / length;
  const sections = Array.from({ length: count }, (_, i) => {
    const from = addDays(today, -(count - i) * length + 1);
    const last = addDays(from, length - 1);
    return { from, to: addDays(from, length), label: short(from, t.locale), title: length === 1 ? formatDay(from, t.locale) : t(`${short(from, t.locale)} bis ${short(last, t.locale)}`, `${short(from, t.locale)} to ${short(last, t.locale)}`) };
  });
  const from = sections[0].from;
  return { sections, from, previous: { from: addDays(from, -Number(key)), to: from } };
}

type Group = {
  eventTypeId: string; hostId: string; active: boolean; moved: boolean; weekday: number; hour: number; count: number;
  /** Davon haben so viele schon begonnen, und zu so vielen ist niemand erschienen */
  begun: number; missed: number;
};
type Day = { day: string; count: number };

const sum = <T>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);

/** Größte zuerst */
function ranked(groups: Group[], key: "eventTypeId" | "hostId") {
  const totals = new Map<string, number>();
  for (const g of groups) totals.set(g[key], (totals.get(g[key]) ?? 0) + g.count);
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

/** Termine nach Wochentag (Zeilen, Montag zuerst) und Stunde (Spalten, von der ersten bis zur letzten benutzten) */
function busyTimes(groups: Group[]) {
  if (!groups.length) return { hours: [], rows: [] };
  const used = groups.map((g) => g.hour);
  const first = Math.min(...used);
  const hours = Array.from({ length: Math.max(...used) - first + 1 }, (_, i) => first + i);
  const rows = Array.from({ length: 7 }, () => hours.map(() => 0));
  for (const g of groups) rows[g.weekday - 1][g.hour - first] += g.count;
  return { hours, rows };
}

export function summarize(period: Period, groups: Group[], days: Day[], replaced: number) {
  const between = (from: string, to: string) => sum(days.filter((d) => d.day >= from && d.day < to), (d) => d.count);
  const active = groups.filter((g) => g.active);
  const booked = sum(groups.filter((g) => !g.moved), (g) => g.count);
  // Ersetzte (verschobene) Buchungen zählen nicht als Absage
  const cancelled = Math.max(0, sum(groups.filter((g) => !g.active), (g) => g.count) - replaced);
  const missed = sum(active, (g) => g.missed);
  return {
    booked,
    bookedBefore: between(period.previous.from, period.previous.to),
    cancelled,
    cancelRate: booked ? cancelled / booked : 0,
    rescheduled: sum(groups.filter((g) => g.moved), (g) => g.count),
    missed,
    missedRate: missed ? missed / sum(active, (g) => g.begun) : 0,
    timeline: period.sections.map((s) => ({ label: s.label, title: s.title, count: between(s.from, s.to) })),
    byEventType: ranked(active, "eventTypeId"),
    byHost: ranked(active, "hostId"),
    busyTimes: busyTimes(active),
  };
}

export async function loadStats(organizationId: string, key: PeriodKey, timeZone: string, t: T, now = Date.now()) {
  const period = periodUntil(dayInZone(now, timeZone), key, t);
  const midnight = (day: string) => new Date(instantInZone(day, "00:00", timeZone));
  const since = midnight(period.from);
  const [groups, days, replaced, negotiations] = await Promise.all([
    db.$queryRaw<Group[]>`
      SELECT "eventTypeId", "hostId", "status" = 'CONFIRMED' AS active, "rescheduledFromId" IS NOT NULL AS moved,
             date_part('isodow', "startTime" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}::text)::int AS weekday,
             date_part('hour', "startTime" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}::text)::int AS hour,
             count(*)::int AS count,
             (count(*) FILTER (WHERE "startTime" <= ${new Date(now)}))::int AS begun, count("noShowAt")::int AS missed
      FROM "Booking" WHERE "organizationId" = ${organizationId} AND "createdAt" >= ${since} AND "status" IN ('CONFIRMED', 'CANCELLED')
      GROUP BY 1, 2, 3, 4, 5, 6`,
    db.$queryRaw<Day[]>`
      SELECT day::text, count FROM (
        SELECT ("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}::text)::date AS day, count(*)::int AS count
        FROM "Booking" WHERE "organizationId" = ${organizationId} AND "createdAt" >= ${midnight(period.previous.from)} AND "rescheduledFromId" IS NULL AND "status" IN ('CONFIRMED', 'CANCELLED')
        GROUP BY 1
      ) d`,
    db.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count FROM "Booking" r JOIN "Booking" b ON b."id" = r."rescheduledFromId"
      WHERE r."organizationId" = ${organizationId} AND r."createdAt" >= ${since} AND b."createdAt" >= ${since}
        AND r."status" IN ('CONFIRMED', 'CANCELLED') AND b."status" = 'CANCELLED'`,
    db.negotiation.groupBy({ by: ["status"], where: { organizationId, createdAt: { gte: since } }, _count: true }),
  ]);
  const inState = (status?: string) => sum(negotiations.filter((n) => !status || n.status === status), (n) => n._count);
  return {
    ...summarize(period, groups, days, replaced[0].count),
    negotiations: { total: inState(), booked: inState("BOOKED"), waiting: inState("AWAITING_APPROVAL") },
  };
}
