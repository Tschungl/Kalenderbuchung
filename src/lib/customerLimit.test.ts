import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "ev", meetUrl: "https://meet.example/abc" })),
  cancelGoogleEvent: vi.fn(async () => {}),
}));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: vi.fn(async () => true) }));

describe.skipIf(!hasDb)("Obergrenze für offene Termine je Kunde", async () => {
  const { db } = await import("@/lib/db");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  const load = async (id: string) => (await loadEventTypeById(id))!;
  const customer = (email: string) => ({ name: "Kundin", email, timeZone: "UTC", guests: [] as string[] });
  const tooMany = /höchstens \d offene Termine/;
  const self = { byCustomer: true };

  beforeAll(async () => {
    f = await createFixture("grenze", 2);
  });
  afterAll(() => f.remove());

  it("gilt von Anfang an mit 5 Terminen, über alle Meeting-Typen, und macht nach einer Absage wieder Platz", async () => {
    expect(f.org.maxOpenPerCustomer).toBe(5);
    const [one, other] = [await load((await f.eventType()).id), await load((await f.eventType()).id)];
    const kim = customer("kim@example.com");
    const first = await createBooking(one, { ...kim, start: inDays(3, "08:00") }, self);
    for (const time of ["09:00", "10:00", "11:00"]) await createBooking(other, { ...kim, start: inDays(3, time) }, self);
    await createBooking(one, { ...kim, start: inDays(3, "12:00") }, self);
    await expect(createBooking(one, { ...kim, start: inDays(3, "13:00") }, self)).rejects.toThrow(tooMany);
    // Verschieben geht weiter, andere Kunden und das Team sind nicht betroffen
    const moved = await rescheduleBooking(first.manageToken, inDays(3, "14:00"));
    await createBooking(one, { ...customer("lea@example.com"), guests: ["kim@example.com"], start: inDays(3, "13:00") }, self);
    await createBooking(one, { ...kim, start: inDays(3, "15:00") }, { approved: true, enteredBy: { userId: f.hosts[0].id, name: "Gastgeber" } });
    await expect(createBooking(one, { ...kim, start: inDays(3, "16:00") }, self)).rejects.toThrow(tooMany);
    await cancelBooking(moved.manageToken);
    await createBooking(one, { ...kim, start: inDays(3, "16:00") }, self);
  });

  it("zählt weder Vergangenes noch Einladungen noch, was das Team eingetragen hat, aber offene Anfragen", async () => {
    const et = await load((await f.eventType({ requiresConfirmation: true })).id);
    const base = { organizationId: f.org.id, eventTypeId: et.id, hostId: f.hosts[1].id };
    const attendee = (isGuest = false) => ({ create: { name: "Ida", email: "ida@example.com", isGuest } });
    const at = (days: number) => ({ startTime: inDays(days, "10:00"), endTime: inDays(days, "10:30") });
    for (let i = 1; i <= 5; i++) {
      await db.booking.create({ data: { ...base, ...at(-i), attendees: attendee() } });
      await db.booking.create({ data: { ...base, ...at(20 + i), attendees: attendee(true) } });
      await db.booking.create({ data: { ...base, ...at(30 + i), enteredById: f.hosts[0].id, attendees: attendee() } });
      await db.booking.create({ data: { ...base, ...at(40 + i), status: "CANCELLED", attendees: attendee() } });
    }
    const ida = customer("ida@example.com");
    for (const time of ["08:00", "09:00", "10:00", "11:00", "12:00"]) await createBooking(et, { ...ida, start: inDays(5, time) }, self);
    await expect(createBooking(et, { ...ida, start: inDays(5, "13:00") }, self)).rejects.toThrow(tooMany);
  });

  it("hält auch, wenn viele Buchungen gleichzeitig ankommen, bei verschiedenen Personen und in Gruppen", async () => {
    await db.organization.update({ where: { id: f.org.id }, data: { maxOpenPerCustomer: 2 } });
    const [single, course] = [await f.eventType(), await f.eventType({ seats: 5 })];
    const second = await f.eventType({ hosts: { create: { userId: f.hosts[1].id } } });
    const types = await Promise.all([single, course, second].map(({ id }) => load(id)));
    const results = await Promise.allSettled(types.flatMap((et, t) => ["08:00", "10:00", "12:00"].map((time) => createBooking(et, { ...customer("max@example.com"), start: inDays(8 + t, time) }, self))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    for (const r of results) if (r.status === "rejected") expect(String(r.reason)).toMatch(tooMany);
    // Auch, wer zu einer bestehenden Gruppe dazukommt
    await createBooking(types[1], { ...customer("eva@example.com"), start: inDays(12, "08:00") }, self);
    await expect(createBooking(types[1], { ...customer("max@example.com"), start: inDays(12, "08:00") }, self)).rejects.toThrow(tooMany);
  });
});
