import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const api = vi.hoisted(() => ({
  freebusy: { query: vi.fn() },
  events: { list: vi.fn(), delete: vi.fn() },
}));
vi.mock("@googleapis/calendar", () => ({
  calendar: () => api,
  auth: {
    OAuth2: class {
      setCredentials() {}
      on() {}
    },
  },
}));

describe.skipIf(!hasDb)("Google Kalender", async () => {
  const { db } = await import("@/lib/db");
  const { cancelGoogleEvent, getGoogleBusy } = await import("./google");
  const { createFixture } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let userId = "";
  const at = (h: number, m = 0) => new Date(Date.UTC(2030, 0, 14, h, m));
  const span = (from: Date, to: Date) => ({ start: from.toISOString(), end: to.toISOString() });
  const event = (id: string, from: Date, to: Date, more = {}) => ({ id, iCalUID: `${id}@google.com`, start: { dateTime: from.toISOString() }, end: { dateTime: to.toISOString() }, ...more });

  beforeAll(async () => {
    f = await createFixture("google");
    userId = f.hosts[0].id;
    await db.account.create({ data: { userId, type: "oidc", provider: "google", providerAccountId: `g-${userId}`, refresh_token: "r" } });
  });
  afterAll(() => f.remove());
  beforeEach(() => vi.clearAllMocks());

  it("hält einen nicht lesbaren Kalender nicht für leer", async () => {
    api.freebusy.query.mockResolvedValue({ data: { calendars: { primary: { errors: [{ reason: "notFound" }], busy: [] } } } });
    await expect(getGoogleBusy(userId, at(8), at(18))).rejects.toThrow("notFound");
  });

  it("lässt beim Verschieben nur den alten Termin weg, nicht einen zweiten zur selben Zeit", async () => {
    api.freebusy.query.mockResolvedValue({ data: { calendars: { primary: { busy: [span(at(9), at(12))] } } } });
    api.events.list.mockResolvedValue({
      data: {
        items: [
          event("alt", at(10), at(11)),
          event("anderer", at(10, 30), at(11, 30)),
          event("abgelehnt", at(10), at(11), { attendees: [{ self: true, responseStatus: "declined" }] }),
          event("frei", at(10), at(11), { transparency: "transparent" }),
          event("geloescht", at(10), at(11), { status: "cancelled" }),
        ],
      },
    });
    const ignore = { start: at(10), end: at(11), eventId: null, uid: "alt@google.com" };
    expect(await getGoogleBusy(userId, at(8), at(18), ignore)).toEqual([
      { start: at(9), end: at(10) },
      { start: at(11), end: at(12) },
      { start: at(10, 30), end: at(11, 30) },
    ]);
    // Liegt der alte Termin außerhalb des Zeitraums, reicht eine Abfrage
    api.events.list.mockClear();
    await getGoogleBusy(userId, at(12), at(18), ignore);
    expect(api.events.list).not.toHaveBeenCalled();
  });

  it("ist zufrieden, wenn der Termin schon gelöscht ist, und meldet echte Fehler", async () => {
    for (const status of [404, 410]) {
      api.events.delete.mockRejectedValueOnce(Object.assign(new Error("weg"), { status }));
      await expect(cancelGoogleEvent(userId, "e1", "team@group.calendar.google.com")).resolves.toBeUndefined();
    }
    expect(api.events.delete.mock.calls[0][0]).toMatchObject({ calendarId: "team@group.calendar.google.com", eventId: "e1" });
    api.events.delete.mockRejectedValueOnce(Object.assign(new Error("Serverfehler"), { status: 500 }));
    await expect(cancelGoogleEvent(userId, "e1")).rejects.toThrow("Serverfehler");
  });
});
