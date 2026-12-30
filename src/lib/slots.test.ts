import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "evt", meetUrl: null })),
  cancelGoogleEvent: vi.fn(async () => undefined),
}));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: async () => true }));

describe.skipIf(!hasDb)("Flexible Meeting-Typen", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, rescheduleBooking } = await import("./booking");
  const { withDuration } = await import("./bookable");
  const { addDays } = await import("./calendarGrid");
  const { getSlotsForEventType, getStartTimes, initialStartTimes, loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;

  const load = async (data: Parameters<typeof f.eventType>[0]) => (await loadEventTypeById((await f.eventType(data)).id))!;
  type Loaded = Awaited<ReturnType<typeof load>>;
  let customer = 0;
  const book = (et: Loaded, start: Date) => createBooking(et, { start, name: "Kim", email: `kim${++customer}@example.com`, timeZone: "UTC", guests: [] });
  const day = (days: number) => addDays(new Date().toISOString().slice(0, 10), days);
  /** Freie Zeiten als „Tag Stunde“, der Tag als Abstand zu heute */
  const free = async (et: Loaded, from: number, to: number) => {
    const slots = await getSlotsForEventType(et, inDays(from, "00:00"), inDays(to, "00:00"));
    return slots.map(({ start }) => `${Math.floor((start.getTime() - inDays(0, "00:00").getTime()) / 86_400_000)} ${start.toISOString().slice(11, 16)}`);
  };
  const freeDays = async (et: Loaded, from: number, to: number) => [...new Set((await free(et, from, to)).map((slot) => Number(slot.split(" ")[0])))];
  /** Wochentag („1“ = Montag) in so vielen Tagen */
  const weekday = (days: number) => String(inDays(days, "00:00").getUTCDay() || 7);

  beforeAll(async () => {
    f = await createFixture("flexibel", 2);
  });
  afterAll(() => f.remove());

  it("bietet bei einem festen Zeitraum nur dessen Tage an, auch weit in der Zukunft", async () => {
    const et = await load({ maxDaysAhead: 5, bookableFrom: day(100), bookableUntil: day(101) });
    expect(await freeDays(et, 98, 104)).toEqual([100, 101]);
    await expect(book(et, inDays(99, "10:00"))).rejects.toMatchObject({ status: 409 });
    await expect(book(et, inDays(102, "00:00"))).rejects.toMatchObject({ status: 409 });
    expect((await book(et, inDays(101, "23:30"))).status).toBe("CONFIRMED");
    // Die Buchungsseite beginnt gleich dort, wo es etwas zu buchen gibt
    const first = (await initialStartTimes(et))!;
    expect([new Date(first.from), new Date(first.to)]).toEqual([inDays(99, "00:00"), inDays(141, "00:00")]);
    expect(first.starts.length).toBeGreaterThan(100);
    // Außerhalb des Zeitraums muss kein Kalender gefragt werden
    google.getGoogleBusy.mockClear();
    expect(await free(et, 10, 20)).toEqual([]);
    expect(await free(await load({ bookableFrom: day(-20), bookableUntil: day(-1) }), 0, 20)).toEqual([]);
    expect(google.getGoogleBusy).not.toHaveBeenCalled();
  });

  it("bietet nur die eigenen Tage und Uhrzeiten an", async () => {
    const weekly = { [weekday(10)]: [{ start: "14:00", end: "15:00" }] };
    const et = await load({ slotStepMin: 30, hours: { enabled: true, beyond: false, weekly } });
    expect(await free(et, 8, 18)).toEqual(["10 14:00", "10 14:30", "17 14:00", "17 14:30"]);
    await expect(book(et, inDays(10, "13:30"))).rejects.toMatchObject({ status: 409 });
    expect((await book(et, inDays(10, "14:30"))).status).toBe("CONFIRMED");
    // Ausgeschaltet bleiben sie nur gespeichert
    expect(await freeDays(await load({ hours: { enabled: false, beyond: false, weekly } }), 8, 11)).toEqual([8, 9, 10]);
  });

  it("geht auf Wunsch über die Arbeitszeit hinaus, aber nie in den Urlaub", async () => {
    const userId = f.hosts[1].id;
    const hours = (beyond: boolean) => ({ enabled: true, beyond, weekly: { [weekday(12)]: [{ start: "18:00", end: "19:00" }] } });
    const hosts = { create: { userId } };
    await db.schedule.update({ where: { userId }, data: { weekly: { [weekday(12)]: [{ start: "09:00", end: "12:00" }] } } });
    const [within, beyond] = [await load({ hosts, slotStepMin: 30, hours: hours(false) }), await load({ hosts, slotStepMin: 30, hours: hours(true) })];
    expect(await free(within, 11, 14)).toEqual([]);
    expect(await free(beyond, 11, 14)).toEqual(["12 18:00", "12 18:30"]);
    await db.schedule.update({ where: { userId }, data: { overrides: [{ date: day(12), intervals: [] }] } });
    expect(await free((await loadEventTypeById(beyond.id))!, 11, 14)).toEqual([]);
    // Beim Aushandeln dehnen sich beide Zeiten gleich weit aus
    await db.schedule.update({ where: { userId }, data: { overrides: [] } });
    const rules = { enabled: true, hours: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((day) => [day, [{ start: "17:00", end: "20:00" }]])), minNoticeMin: 0, approval: "outside" as const, maxTurns: 12, instructions: "" };
    const extended = await getSlotsForEventType((await loadEventTypeById(within.id))!, inDays(12, "00:00"), inDays(13, "00:00"), { rules });
    expect(extended.map((s) => s.start.toISOString().slice(11, 16))).toEqual(["17:00", "17:30", "18:00", "18:30", "19:00", "19:30"]);
  });

  it("liefert die Zeiten für alle Längen auf einmal, ohne Lücke zwischen zwei Abfragen", async () => {
    const et = await load({ durationMin: 60, moreDurations: [30, 90], slotStepMin: 30 });
    await book(et, inDays(20, "10:00"));
    const times = await getStartTimes(et, inDays(20, "08:00"), inDays(20, "11:30"));
    const read = times.starts.map((start, i) => `${new Date(start * 60_000).toISOString().slice(11, 16)} ${times.longer![i]}`);
    expect(read).toEqual(["08:00 2", "08:30 2", "09:00 1", "09:30 0", "11:00 2"]);
    const parts = await Promise.all([getStartTimes(et, inDays(21, "00:00"), inDays(22, "00:00")), getStartTimes(et, inDays(22, "00:00"), inDays(23, "00:00"))]);
    const whole = await getStartTimes(et, inDays(21, "00:00"), inDays(23, "00:00"));
    expect(parts.flatMap((p) => p.starts)).toEqual(whole.starts);
    expect(parts.map((p) => p.longer).join("")).toBe(whole.longer);
    expect((await getStartTimes(await load({}), inDays(21, "00:00"), inDays(22, "00:00"))).longer).toBeUndefined();
  });

  it("belegt die ganze gewählte Länge und behält sie beim Verschieben", async () => {
    const et = await load({ durationMin: 30, moreDurations: [90] });
    const long = await book(withDuration(et, 90)!, inDays(30, "10:00"));
    expect(long.endTime).toEqual(inDays(30, "11:30"));
    await expect(book(et, inDays(30, "11:00"))).rejects.toMatchObject({ status: 409 });
    await expect(book(withDuration(et, 90)!, inDays(30, "09:00"))).rejects.toMatchObject({ status: 409 });
    await book(et, inDays(31, "11:00"));
    // Auch wenn es diese Länge inzwischen nicht mehr gibt
    await db.eventType.update({ where: { id: et.id }, data: { moreDurations: [] } });
    await expect(rescheduleBooking(long.manageToken, inDays(31, "10:00"))).rejects.toMatchObject({ status: 409 });
    const moved = await rescheduleBooking(long.manageToken, inDays(31, "11:30"));
    expect([moved.startTime, moved.endTime]).toEqual([inDays(31, "11:30"), inDays(31, "13:00")]);
  });
});
