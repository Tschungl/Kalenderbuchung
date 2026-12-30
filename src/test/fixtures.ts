import type { Prisma, User } from "@prisma/client";
import { db } from "@/lib/db";

/** Gemeinsame Testdaten: eine Organisation mit Gastgebern, die rund um die Uhr verfügbar sind. */
const ALL_DAY = [{ start: "00:00", end: "23:59" }];
export const ALWAYS = { "1": ALL_DAY, "2": ALL_DAY, "3": ALL_DAY, "4": ALL_DAY, "5": ALL_DAY, "6": ALL_DAY, "7": ALL_DAY };

/** Verbundenes Google-Konto. Ohne Kalender bietet niemand freie Zeiten an. */
export const calendarAccount = (id: string, more: Partial<Prisma.AccountCreateWithoutUserInput> = {}): Prisma.AccountCreateWithoutUserInput => ({
  type: "oidc",
  provider: "google",
  providerAccountId: `google-${id}`,
  refresh_token: "r",
  scope: "openid https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events",
  ...more,
});

export type Fixture = Awaited<ReturnType<typeof createFixture>>;

export async function createFixture(name: string, hostCount = 1) {
  const suffix = `${name}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const org = await db.organization.create({ data: { name: `Test ${name}`, slug: suffix } });
  const hosts: User[] = [];
  for (let i = 1; i <= hostCount; i++) {
    hosts.push(
      await db.user.create({
        data: {
          name: `Gastgeber ${i}`,
          email: `host${i}-${suffix}@example.com`,
          timeZone: "UTC",
          schedule: { create: { timeZone: "UTC", weekly: ALWAYS } },
          memberships: { create: { organizationId: org.id, role: i === 1 ? "OWNER" : "MEMBER" } },
          accounts: { create: calendarAccount(`${i}-${suffix}`) },
        },
      }),
    );
  }
  let count = 0;
  return {
    org,
    hosts,
    /** Meeting-Typ: einzeln beim ersten Gastgeber, sonst mit allen */
    eventType: (data: Partial<Prisma.EventTypeUncheckedCreateInput> = {}) =>
      db.eventType.create({
        data: {
          organizationId: org.id,
          slug: `typ-${++count}`,
          title: "Beratung",
          minNoticeMin: 0,
          maxGuests: 3,
          hosts: { create: (data.mode && data.mode !== "SINGLE" ? hosts : hosts.slice(0, 1)).map((h) => ({ userId: h.id })) },
          ...data,
        },
      }),
    async remove() {
      await db.job.deleteMany({ where: { organizationId: org.id } });
      await db.organization.deleteMany({ where: { id: org.id } });
      await db.user.deleteMany({ where: { id: { in: hosts.map((h) => h.id) } } });
    },
  };
}

/** Uhrzeit (UTC) an einem Tag in `days` Tagen */
export function inDays(days: number, time: string) {
  return new Date(`${new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)}T${time}:00Z`);
}
