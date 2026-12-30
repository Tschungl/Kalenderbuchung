import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BusyInterval, WeeklyHours } from "./availability";

/** Belegte Zeiten in den simulierten Kalendern. Wie bei Google kommt nur, was in den gefragten Zeitraum hineinreicht. */
const calendars = new Map<string, BusyInterval[]>();
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async ({ userId }: { userId: string }, _calendars: string[], from: Date, to: Date) => (calendars.get(userId) ?? []).filter((b) => b.end > from && b.start < to)),
}));

const CASES = Number(process.env.RANDOM_CASES) || 12;
let seed = (Number(process.env.RANDOM_SEED) || 1) * 7919;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const chance = (p: number) => random() < p;
const int = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const ZONES = ["Europe/Berlin", "America/New_York", "Asia/Kolkata", "UTC"];

/**
 * Die Buchungsseite fragt sechs Wochen auf einmal ab und nimmt dafür zwischengespeicherte Kalender. Beim Buchen zählt nur die
 * eine Zeit, frisch gefragt. Beides muss dasselbe ergeben: Sonst steht dort eine Zeit, die beim Klick nicht mehr frei ist.
 */
describe.skipIf(!process.env.DATABASE_URL)("Angezeigte Zeiten sind buchbar", async () => {
  const { db } = await import("@/lib/db");
  const { forgetBusy } = await import("./busyCache");
  const { getSlotsForEventType, getStartTimes, loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeAll(async () => {
    f = await createFixture("zufall", 3);
  });
  afterAll(() => f.remove());

  const time = (quarter: number) => `${String(Math.floor(quarter / 4)).padStart(2, "0")}:${String((quarter % 4) * 15).padStart(2, "0")}`;
  const weekly = (): WeeklyHours =>
    Object.fromEntries(
      ["1", "2", "3", "4", "5", "6", "7"].filter(() => chance(0.85)).map((day) => {
        const [a, b, c, d] = [int(0, 40), int(41, 55), int(55, 70), int(71, 95)];
        return [day, chance(0.6) ? [{ start: time(a), end: time(b) }, { start: time(c), end: time(d) }] : [{ start: time(a), end: chance(0.2) ? "23:59" : time(d) }]];
      }),
    );
  const buffer = () => pick([0, 0, 10, 30, 240]);

  it("und alle anderen nicht", async () => {
    const seen = { frei: 0, belegt: 0 };
    for (let n = 0; n < CASES; n++) {
      const began = seed;
      const first = int(3, 40);
      const at = (quarters: number) => new Date(inDays(first, "00:00").getTime() + quarters * 15 * MIN);
      const mode = pick(["SINGLE", "COLLECTIVE", "ROUND_ROBIN"] as const);
      const hosts = mode === "SINGLE" ? [pick(f.hosts)] : f.hosts;
      for (const { id: userId } of f.hosts) {
        const timeZone = pick(ZONES);
        await db.schedule.update({ where: { userId }, data: { timeZone, weekly: weekly(), maxPerDay: pick([null, null, 1, 3]), overrides: chance(0.3) ? [{ date: at(100).toISOString().slice(0, 10), intervals: [] }] : [] } });
        calendars.set(userId, Array.from({ length: int(0, 6) }, () => int(-60, 460)).map((q) => ({ start: at(q), end: at(q + int(1, 20)) })));
        forgetBusy(userId);
      }
      const other = await f.eventType({ bufferBeforeMin: buffer(), bufferAfterMin: buffer() });
      const { id } = await f.eventType({
        mode,
        durationMin: pick([15, 30, 45, 60, 240]),
        slotStepMin: pick([5, 15, 20, 30, 45]),
        bufferBeforeMin: buffer(),
        bufferAfterMin: buffer(),
        minNoticeMin: pick([0, 5 * 24 * 60]),
        maxDaysAhead: pick([5, 60, 365]),
        maxPerDay: pick([null, null, 1, 2]),
        maxPerWeek: pick([null, null, 3]),
        bookableFrom: null,
        ...(chance(0.25) ? { bookableFrom: at(96).toISOString().slice(0, 10), bookableUntil: at(192).toISOString().slice(0, 10) } : {}),
        ...(chance(0.3) ? { hours: { enabled: true, beyond: chance(0.5), weekly: weekly() } } : {}),
        hosts: { create: hosts.map((h) => ({ userId: h.id, required: chance(0.7) })) },
      });
      for (let i = int(0, 8); i > 0; i--) {
        const start = at(int(-200, 500));
        const host = pick(f.hosts);
        const attendees = { create: { name: "Kim", email: "kim@example.com", timeZone: "UTC" } };
        await db.booking.create({ data: { organizationId: f.org.id, eventTypeId: pick([id, other.id]), hostId: host.id, coHostIds: [], startTime: start, endTime: new Date(start.getTime() + 60 * MIN), status: pick(["CONFIRMED", "CONFIRMED", "PENDING", "CANCELLED"]), attendees } });
      }

      const et = (await loadEventTypeById(id))!;
      const length = et.durationMin * MIN;
      const [from, to] = [at(0), new Date(at(0).getTime() + 4 * DAY)];
      const shown = new Set((await getStartTimes(et, from, to)).starts.map((start) => start * MIN));
      const others = Array.from({ length: 40 }, () => from.getTime() + int(0, 4 * 288 - 1) * 5 * MIN).filter((start) => !shown.has(start));
      const some = [...shown].filter(() => shown.size < 40 || chance(40 / shown.size));
      for (const start of [...some, ...others]) {
        const slots = await getSlotsForEventType(et, new Date(start), new Date(start + length));
        const free = slots.some((slot) => slot.start.getTime() === start);
        expect(free, `Fall ${n}, Zufallszahl ${began}, ${new Date(start).toISOString()}`).toBe(shown.has(start));
        seen[free ? "frei" : "belegt"]++;
      }
      await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    }
    expect(seen.frei).toBeGreaterThan(CASES * 5);
    expect(seen.belegt).toBeGreaterThan(CASES * 10);
  });
});
