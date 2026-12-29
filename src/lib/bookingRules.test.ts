import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async (_account: unknown, _calendarId: string, _event: { description?: string; location?: string; attendees: { email: string }[] }) => ({ eventId: "evt", meetUrl: null })),
  cancelGoogleEvent: vi.fn(async () => undefined),
}));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: async () => true }));

describe.skipIf(!hasDb)("Regeln für Buchungen", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, createBookingWithAnswers, cancelBooking, rescheduleBooking } = await import("./booking");
  const { getSlotsForEventType, loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;

  const load = async (data: Parameters<typeof f.eventType>[0]) => (await loadEventTypeById((await f.eventType(data)).id))!;
  type Loaded = Awaited<ReturnType<typeof load>>;
  let customer = 0;
  const book = (et: Loaded, start: Date) => createBooking(et, { start, name: "Kim", email: `kim${++customer}@example.com`, timeZone: "UTC", guests: [] });
  /** Tage (UTC) mit mindestens einer freien Zeit, als Abstand zu heute */
  const freeDays = async (et: Loaded, from: number, to: number) => {
    const slots = await getSlotsForEventType(et, inDays(from, "00:00"), inDays(to, "00:00"));
    const free = new Set(slots.map((s) => s.start.toISOString().slice(0, 10)));
    return Array.from({ length: to - from }, (_, i) => from + i).filter((day) => free.has(inDays(day, "00:00").toISOString().slice(0, 10)));
  };
  /** Nächster Montag, der mindestens `days` Tage entfernt ist */
  const monday = (days: number) => {
    while (inDays(days, "00:00").getUTCDay() !== 1) days++;
    return days;
  };

  beforeAll(async () => {
    f = await createFixture("regeln", 2);
  });
  afterAll(() => f.remove());

  it("vergibt bei einem Tageslimit nicht mehr Termine, auch nicht gleichzeitig", async () => {
    const et = await load({ maxPerDay: 2 });
    const starts = ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"].map((time) => inDays(10, time));
    const results = await Promise.allSettled(starts.map((start) => book(et, start)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await freeDays(et, 9, 12)).toEqual([9, 11]);
    // Am vollen Tag lässt sich weiter umplanen, von außen kommt aber nichts dazu
    const [first] = await db.booking.findMany({ where: { eventTypeId: et.id, status: "CONFIRMED" } });
    const moved = await rescheduleBooking(first.manageToken, inDays(10, "17:00"));
    expect(moved.startTime).toEqual(inDays(10, "17:00"));
    const other = await book(et, inDays(11, "08:00"));
    await expect(rescheduleBooking(other.manageToken, inDays(10, "18:00"))).rejects.toMatchObject({ status: 409 });
    // Eine Absage macht den Tag wieder frei
    await cancelBooking(moved.manageToken);
    expect(await freeDays(et, 9, 12)).toEqual([9, 10, 11]);
  });

  it("zählt beim Wochenlimit von Montag bis Sonntag", async () => {
    const et = await load({ maxPerWeek: 1 });
    const start = monday(14);
    await book(et, inDays(start + 6, "20:00")); // Sonntag
    expect(await freeDays(et, start - 1, start + 8)).toEqual([start - 1, start + 7]);
  });

  it("zählt das eigene Tageslimit über alle Meeting-Typen", async () => {
    await db.schedule.update({ where: { userId: f.hosts[1].id }, data: { maxPerDay: 1 } });
    const hosts = { create: { userId: f.hosts[1].id } };
    const [one, two] = [await load({ hosts }), await load({ hosts })];
    const results = await Promise.allSettled([book(one, inDays(12, "08:00")), book(two, inDays(12, "15:00"))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await freeDays(two, 12, 14)).toEqual([13]);
  });

  it("lässt Kunden nur bis zur Frist ändern, das Team immer", async () => {
    const et = await load({ changeNoticeMin: 3 * 24 * 60 });
    const [late, early] = [await book(et, inDays(2, "10:00")), await book(et, inDays(5, "10:00"))];
    await expect(cancelBooking(late.manageToken)).rejects.toMatchObject({ status: 403, message: expect.stringContaining("nur bis") });
    await expect(rescheduleBooking(late.manageToken, inDays(6, "10:00"))).rejects.toMatchObject({ status: 403 });
    expect((await rescheduleBooking(late.manageToken, inDays(2, "12:00"), { byTeam: true })).status).toBe("CONFIRMED");
    expect((await cancelBooking(early.manageToken)).status).toBe("CANCELLED");
  });

  it("bucht nur mit gültigen Antworten und trägt sie in den Kalender ein", async () => {
    const et = await load({
      locationType: "PHONE",
      maxGuests: 0,
      intake: {
        enabled: true,
        mode: "form",
        questions: [
          { id: "tel", text: "Telefonnummer", kind: "phone", required: true },
          { id: "thema", text: "Worum geht es?", kind: "select", required: true, options: ["Angebot", "Support"] },
          { id: "wer", text: "Wer kommt noch?", kind: "participant", required: false },
        ],
      },
    });
    const request = { start: inDays(15, "10:00"), name: "Kim", email: "kim@example.com", timeZone: "UTC", guests: [] };
    await expect(createBookingWithAnswers(et, request, { tel: "030 123456" })).rejects.toMatchObject({ message: expect.stringContaining("Worum geht es?") });
    await expect(createBookingWithAnswers(et, request, { tel: "030 123456", thema: "Anderes" })).rejects.toMatchObject({ status: 400 });
    expect(await db.booking.count({ where: { eventTypeId: et.id } })).toBe(0);

    const answers = { tel: "030 123456", thema: "Angebot", wer: { name: "Ida", email: "ida@example.com" } };
    const booking = await createBookingWithAnswers(et, request, answers);
    expect(booking.intakeAnswers).toEqual([
      { questionId: "tel", question: "Telefonnummer", answer: "030 123456" },
      { questionId: "thema", question: "Worum geht es?", answer: "Angebot" },
      { questionId: "wer", question: "Wer kommt noch?", answer: "Ida <ida@example.com>" },
    ]);
    const event = google.createGoogleEvent.mock.calls.at(-1)![2];
    expect(event.description).toContain("Worum geht es? Angebot");
    expect(event.location).toContain("030 123456");
    expect(event.attendees.map((a) => a.email)).toEqual(["kim@example.com", "ida@example.com"]);
    // Beim Verschieben bleiben Antworten und Personen erhalten
    expect((await rescheduleBooking(booking.manageToken, inDays(15, "12:00"))).intakeAnswers).toEqual(booking.intakeAnswers);
  });
});
