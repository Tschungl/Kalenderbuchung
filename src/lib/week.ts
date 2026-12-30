import type { Prisma } from "@prisma/client";
import { earliestStart, type DateOverride } from "@/lib/availability";
import { hostedBy, visibleBookings, type Access } from "@/lib/bookingFilter";
import { bookingPath, OPEN_STATUS } from "@/lib/bookingStatus";
import { db } from "@/lib/db";
import { groupPath, takenByGroup } from "@/lib/group";
import { holidaysOf } from "@/lib/holidays";
import { seatsText } from "@/lib/seats";
import { both, type Both, type T } from "@/lib/texts/team";

/** Was in der Wochenansicht des Dashboards steht. Wo es steht, rechnet src/lib/weekLayout.ts. */

export type WeekAppointment = {
  id: string;
  href: string;
  /** ms seit 1970 */
  start: number;
  end: number;
  hostIds: string[];
  /** Name des Kunden, bei Gruppen der Titel */
  name: string;
  /** Worum es geht, bei Gruppen die belegten Plätze */
  about: string;
  state: "fest" | "angefragt" | "geloescht" | "abgelehnt";
};

/** Feste Termine und offene Anfragen, die in den Zeitraum hineinreichen, aufsteigend. Ein Gruppentermin steht einmal da. */
export async function appointmentsBetween(access: Access, host: string | undefined, from: Date, to: Date, t: T): Promise<WeekAppointment[]> {
  const where = {
    ...visibleBookings(access),
    ...(host ? { AND: hostedBy(host) } : {}),
    status: { in: OPEN_STATUS },
    startTime: { gte: earliestStart(from), lt: to },
    endTime: { gt: from },
  } satisfies Prisma.BookingWhereInput;
  const [single, groups] = await Promise.all([
    db.booking.findMany({
      where: { ...where, groupId: null },
      select: {
        id: true, startTime: true, endTime: true, hostId: true, coHostIds: true, status: true, calendarGoneAt: true, calendarDeclinedAt: true,
        eventType: { select: { title: true } },
        attendees: { where: { isGuest: false }, select: { name: true }, take: 1 },
      },
    }),
    // Ein Kurs hat schnell hundert Buchungen, gebraucht wird aber nur eine Zeile
    db.booking.groupBy({ by: ["groupId", "startTime", "endTime", "hostId", "coHostIds", "eventTypeId"], where: { ...where, groupId: { not: null } }, _max: { calendarGoneAt: true } }),
  ]);
  const [types, taken] = await Promise.all([
    groups.length ? db.eventType.findMany({ where: { id: { in: groups.map((g) => g.eventTypeId) } }, select: { id: true, title: true, seats: true } }) : [],
    takenByGroup(groups.map((g) => g.groupId!)),
  ]);
  const typeOf = new Map(types.map((type) => [type.id, type]));
  const common = (b: { startTime: Date; endTime: Date; hostId: string; coHostIds: string[] }) => ({ start: b.startTime.getTime(), end: b.endTime.getTime(), hostIds: [b.hostId, ...b.coHostIds] });
  return [
    ...single.map((b): WeekAppointment => ({
      ...common(b),
      id: b.id,
      href: bookingPath(b.id),
      name: b.attendees[0]?.name ?? t("Ohne Namen", "No name"),
      about: b.eventType.title,
      state: b.status === "PENDING" ? "angefragt" : b.calendarGoneAt ? "geloescht" : b.calendarDeclinedAt ? "abgelehnt" : "fest",
    })),
    ...groups.map((g): WeekAppointment => {
      const { title, seats } = typeOf.get(g.eventTypeId)!;
      return { ...common(g), id: g.groupId!, href: groupPath(g.groupId!), name: title, about: `${seatsText(seats, taken.get(g.groupId!) ?? 0, t)} ${t("Plätzen", "places")}`, state: g._max.calendarGoneAt ? "geloescht" : "fest" };
    }),
  ].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));
}

type OwnDays = { overrides: Prisma.JsonValue; holidays: string | null } | null;

/** Warum jemand an einem Tag keine Termine annimmt: eigene Ausnahme oder Feiertag. `null`: kein besonderer Tag. */
export function dayOff(schedule: OwnDays, day: string): Both | null {
  const own = ((schedule?.overrides ?? []) as DateOverride[]).findLast((o) => o.date === day);
  if (own) return own.intervals.length ? null : both("Nicht da", "Away");
  return (schedule?.holidays && holidaysOf(schedule.holidays, Number(day.slice(0, 4))).find((h) => h.date === day)?.name) || null;
}
