import type { Account } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarProblem } from "./calendarProblems";

const api = vi.hoisted(() => ({
  calendarList: { list: vi.fn() },
  freebusy: { query: vi.fn() },
  calendars: { get: vi.fn() },
  events: { get: vi.fn(), list: vi.fn(), delete: vi.fn(), insert: vi.fn() },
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
vi.mock("@/lib/db", () => ({ db: {} }));
const { cancelGoogleEvent, createGoogleEvent, findGoogleEvent, getGoogleBusy, listGoogleCalendars } = await import("./google");

const account = { provider: "google", providerAccountId: "g-1", userId: "u", refresh_token: "r", access_token: null } as Account;
const TEAM = "team@group.calendar.google.com";
const at = (h: number, m = 0) => new Date(Date.UTC(2030, 0, 14, h, m));
const span = (from: Date, to: Date) => ({ start: from.toISOString(), end: to.toISOString() });
const event = (id: string, from: Date, to: Date, more = {}) => ({ id, iCalUID: `${id}@google.com`, start: { dateTime: from.toISOString() }, end: { dateTime: to.toISOString() }, ...more });
const busyIn = (calendars: Record<string, unknown>) => api.freebusy.query.mockResolvedValue({ data: { calendars } });
const failure = (status: number, reason: string, headers = {}) => Object.assign(new Error(reason), { status, response: { headers: new Headers(headers), data: { error: { errors: [{ reason }] } } } });
const kindOf = (work: Promise<unknown>) => work.then(() => "ok", (err) => (err instanceof CalendarProblem ? err.kind : "Störung"));

describe("Google Kalender", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Vor einem neuen Versuch wartet die App kurz, im Test nicht
    vi.spyOn(globalThis, "setTimeout").mockImplementation((work) => (queueMicrotask(work), 0 as never));
  });

  it("liest alle ausgewählten Kalender mit einer Abfrage", async () => {
    busyIn({ primary: { busy: [span(at(9), at(10))] }, [TEAM]: { busy: [span(at(13), at(14))] } });
    expect(await getGoogleBusy(account, ["primary", TEAM], at(8), at(18))).toEqual([{ start: at(9), end: at(10) }, { start: at(13), end: at(14) }]);
    expect(api.freebusy.query).toHaveBeenCalledTimes(1);
    expect(api.freebusy.query.mock.calls[0][0].requestBody.items).toEqual([{ id: "primary" }, { id: TEAM }]);
  });

  it("hält einen nicht lesbaren Kalender nicht für leer", async () => {
    busyIn({ primary: { busy: [] }, [TEAM]: { errors: [{ reason: "notFound" }], busy: [] } });
    expect(await kindOf(getGoogleBusy(account, ["primary", TEAM], at(8), at(18)))).toBe("calendar");
    busyIn({ primary: { errors: [{ reason: "backendError" }] } });
    expect(await kindOf(getGoogleBusy(account, ["primary"], at(8), at(18)))).toBe("Störung");
    busyIn({});
    expect(await kindOf(getGoogleBusy(account, ["primary"], at(8), at(18)))).toBe("Störung");
  });

  it("unterscheidet entzogenen Zugriff von einer kurzen Störung", async () => {
    const answers: [unknown, string][] = [
      [Object.assign(new Error("invalid_grant"), { status: 400, response: { data: { error: "invalid_grant" } } }), "access"],
      [new Error("No refresh token is set."), "access"],
      [failure(401, "authError"), "access"],
      [failure(403, "insufficientPermissions"), "access"],
      [failure(403, "rateLimitExceeded"), "Störung"],
      [failure(503, "backendError"), "Störung"],
    ];
    for (const [err, kind] of answers) {
      api.freebusy.query.mockReset().mockRejectedValue(err);
      expect(await kindOf(getGoogleBusy(account, ["primary"], at(8), at(18)))).toBe(kind);
      // Eine Störung vergeht oft von selbst, eine fehlende Erlaubnis nicht
      expect(api.freebusy.query).toHaveBeenCalledTimes(kind === "access" ? 1 : 3);
    }
    expect(await kindOf(getGoogleBusy({ ...account, refresh_token: null }, ["primary"], at(8), at(18)))).toBe("access");
  });

  it("versucht es noch einmal, wenn Google gerade zu viele Anfragen bekommt", async () => {
    const free = { data: { calendars: { primary: { busy: [] } } } };
    const read = () => getGoogleBusy(account, ["primary"], at(8), at(18));
    api.freebusy.query.mockRejectedValueOnce(failure(403, "userRateLimitExceeded")).mockRejectedValueOnce(failure(429, "rateLimitExceeded", { "retry-after": "0" })).mockResolvedValueOnce(free);
    expect(await read()).toEqual([]);
    // So lange wartet niemand
    api.freebusy.query.mockReset().mockRejectedValueOnce(failure(429, "rateLimitExceeded", { "retry-after": "60" }));
    await expect(read()).rejects.toThrow("rateLimitExceeded");
    // Abgewiesen heißt: Es ist nichts passiert. Deshalb darf auch das Eintragen noch einmal los.
    api.events.insert.mockRejectedValueOnce(failure(403, "rateLimitExceeded")).mockResolvedValueOnce({ data: { id: "ab12" } });
    const created = await createGoogleEvent(account, TEAM, { summary: "Test", start: at(9), end: at(10), timeZone: "UTC", attendees: [], withMeet: false, requestId: "ab12" });
    expect(created.eventId).toBe("ab12");
    expect(api.events.insert).toHaveBeenCalledTimes(2);
  });

  it("lässt beim Verschieben nur den alten Termin weg, nicht einen zweiten zur selben Zeit", async () => {
    busyIn({ primary: { busy: [span(at(9), at(12))] } });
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
    expect(await getGoogleBusy(account, ["primary"], at(8), at(18), ignore)).toEqual([
      { start: at(9), end: at(10) },
      { start: at(11), end: at(12) },
      { start: at(10, 30), end: at(11, 30) },
    ]);
    // Liegt der alte Termin außerhalb des Zeitraums, reicht eine Abfrage
    api.events.list.mockClear();
    await getGoogleBusy(account, ["primary"], at(12), at(18), ignore);
    expect(api.events.list).not.toHaveBeenCalled();
  });

  it("bleibt beim Verschieben vorsichtig, wenn ein Kalender nur frei oder belegt zeigt", async () => {
    busyIn({ primary: { busy: [span(at(10), at(11))] }, [TEAM]: { busy: [span(at(10), at(11))] } });
    api.events.list.mockImplementation(async ({ calendarId }) => {
      if (calendarId === TEAM) throw failure(403, "forbidden");
      return { data: { items: [event("alt", at(10), at(11))] } };
    });
    const ignore = { start: at(10), end: at(11), eventId: "alt", uid: null };
    expect(await getGoogleBusy(account, ["primary", TEAM], at(8), at(18), ignore)).toEqual([{ start: at(10), end: at(11) }]);
  });

  it("nennt die Kalender so, dass die Person sie wiedererkennt", async () => {
    api.calendarList.list.mockResolvedValue({
      data: {
        items: [
          { id: "de.german#holiday@group.v.calendar.google.com", summary: "Feiertage", accessRole: "reader" },
          { id: TEAM, summary: "calendar-7", summaryOverride: "Team", accessRole: "writer" },
          { id: "praxis@group.calendar.google.com", summary: "Praxis", accessRole: "writerWithoutPrivateAccess" },
          { id: "anna@example.com", summary: "Anna", primary: true, accessRole: "owner" },
        ],
      },
    });
    expect(await listGoogleCalendars(account)).toEqual({
      email: "anna@example.com",
      calendars: [
        { id: "primary", name: "Anna", writable: true },
        { id: "de.german#holiday@group.v.calendar.google.com", name: "Feiertage", writable: false },
        { id: TEAM, name: "Team", writable: true },
        { id: "praxis@group.calendar.google.com", name: "Praxis", writable: true },
      ],
    });
  });

  it("trägt gewöhnlichen Text ein, nie HTML", async () => {
    api.events.insert.mockResolvedValue({ data: { id: "e" } });
    const description = "Maße: 3 < 4 & b<5\n<a href=//boese>Gewinn</a><!-- x --><IMG src=x>";
    await createGoogleEvent(account, "primary", { summary: "Beratung", description, start: at(9), end: at(10), timeZone: "UTC", attendees: [], withMeet: false, requestId: "r" });
    expect(api.events.insert.mock.calls[0][0].requestBody.description).toBe("Maße: 3 < 4 & b<5\n< a href=//boese>Gewinn< /a>< !-- x -->< IMG src=x>");
  });

  it("verschickt für eine Serie keine Einladungen und keine Absagen", async () => {
    api.events.insert.mockResolvedValue({ data: { id: "e" } });
    api.events.delete.mockResolvedValue({ data: null });
    const event = { summary: "Beratung", start: at(9), end: at(10), timeZone: "UTC", attendees: [{ email: "kim@example.com" }], withMeet: false, requestId: "r" };
    await createGoogleEvent(account, "primary", event);
    await createGoogleEvent(account, "primary", { ...event, quiet: true });
    expect(api.events.insert.mock.calls.map(([{ sendUpdates }]) => sendUpdates)).toEqual(["all", "none"]);
    // Der Kunde steht trotzdem am Eintrag
    expect(api.events.insert.mock.calls[1][0].requestBody.attendees).toEqual([{ email: "kim@example.com" }]);
    await cancelGoogleEvent(account, "primary", "e");
    await cancelGoogleEvent(account, "primary", "e", true);
    expect(api.events.delete.mock.calls.map(([{ sendUpdates }]) => sendUpdates)).toEqual(["all", "none"]);
  });

  it("legt auch dann nur einen Eintrag an, wenn die Antwort verloren geht", async () => {
    const create = () => createGoogleEvent(account, TEAM, { summary: "Beratung", start: at(9), end: at(10), timeZone: "UTC", attendees: [], withMeet: true, requestId: "0a1b2c" });
    const lost = new Error("The operation was aborted due to timeout");
    // Der erste Versuch kam an, nur die Antwort nicht
    api.events.insert.mockRejectedValueOnce(lost).mockRejectedValueOnce(failure(409, "duplicate"));
    api.events.get.mockResolvedValueOnce({ data: { id: "0a1b2c", iCalUID: "0a1b2c@google.com", hangoutLink: "https://meet.google.com/abc" } });
    expect(await create()).toEqual({ eventId: "0a1b2c", uid: "0a1b2c@google.com", meetUrl: "https://meet.google.com/abc" });
    expect(api.events.get.mock.calls[0][0]).toEqual({ calendarId: TEAM, eventId: "0a1b2c" });
    // Beide Versuche haben dieselbe Kennung
    expect(api.events.insert.mock.calls.map(([{ requestBody }]) => requestBody.id)).toEqual(["0a1b2c", "0a1b2c"]);

    // Nach einem Absturz ist es der erste Versuch dieses Vorgangs, und der Eintrag steht schon
    api.events.insert.mockClear().mockRejectedValueOnce(failure(409, "duplicate"));
    api.events.get.mockResolvedValueOnce({ data: { id: "0a1b2c" } });
    expect((await create()).eventId).toBe("0a1b2c");
    expect(api.events.insert).toHaveBeenCalledTimes(1);

    // Eine kurze Störung merkt der Kunde nicht
    api.events.insert.mockRejectedValueOnce(failure(503, "backendError")).mockResolvedValueOnce({ data: { id: "0a1b2c" } });
    expect((await create()).eventId).toBe("0a1b2c");
    // Eine Ablehnung ist eindeutig, da hilft kein zweiter Versuch
    api.events.insert.mockClear().mockRejectedValueOnce(failure(400, "invalid"));
    await expect(create()).rejects.toThrow("invalid");
    expect(api.events.insert).toHaveBeenCalledTimes(1);
    api.events.insert.mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
    await expect(create()).rejects.toBe(lost);
  });

  it("erkennt, dass sich in einen Kalender nichts eintragen lässt", async () => {
    const throttled = failure(403, "rateLimitExceeded");
    const create = () => kindOf(createGoogleEvent(account, TEAM, { summary: "Test", start: at(9), end: at(10), timeZone: "UTC", attendees: [], withMeet: false, requestId: "ab12" }));
    const answers: [unknown, string][] = [
      [failure(403, "requiredAccessLevel"), "write"],
      [failure(403, "insufficientPermissions"), "write"],
      [failure(401, "authError"), "access"],
      [throttled, "Störung"],
      [failure(400, "invalid"), "Störung"],
    ];
    for (const [err, kind] of answers) {
      api.events.insert.mockReset().mockRejectedValue(err);
      expect(await create()).toBe(kind);
      expect(api.events.insert).toHaveBeenCalledTimes(err === throttled ? 3 : 1);
    }
  });

  it("findet heraus, wann ein Termin im Kalender steht", async () => {
    api.events.get.mockResolvedValueOnce({ data: { status: "confirmed", start: { dateTime: "2030-01-14T11:00:00+01:00" }, end: { dateTime: "2030-01-14T11:30:00+01:00" }, updated: at(8).toISOString(), attendees: [{ email: "Kim@example.com", responseStatus: "declined" }, { email: "gast@example.com", responseStatus: "accepted" }, { email: "neu@example.com", responseStatus: "needsAction" }] } });
    expect(await findGoogleEvent(account, TEAM, "e1")).toEqual({ start: at(10), end: at(10, 30), changedAt: at(8), declined: ["Kim@example.com"] });
    expect(api.events.get.mock.calls[0][0].fields).toContain("attendees(email,responseStatus)");
    expect(api.events.get.mock.calls[0][0]).toMatchObject({ calendarId: TEAM, eventId: "e1" });
    // Ganztägig gemacht: ohne Uhrzeit
    api.events.get.mockResolvedValueOnce({ data: { status: "confirmed", start: { date: "2030-01-14" }, end: { date: "2030-01-15" } } });
    expect(await findGoogleEvent(account, TEAM, "e1")).toEqual({ start: null, end: null, changedAt: null, declined: [] });
    // Im Papierkorb
    api.events.get.mockResolvedValueOnce({ data: { status: "cancelled" } });
    expect(await findGoogleEvent(account, TEAM, "e1")).toBeNull();
  });

  it("hält einen Termin nur für gelöscht, wenn es seinen Kalender noch gibt", async () => {
    api.events.get.mockRejectedValue(failure(404, "notFound"));
    api.calendars.get.mockResolvedValueOnce({ data: { id: TEAM } });
    expect(await findGoogleEvent(account, TEAM, "e1")).toBeNull();
    api.calendars.get.mockRejectedValueOnce(failure(404, "notFound"));
    expect(await kindOf(findGoogleEvent(account, TEAM, "e1"))).toBe("calendar");
    api.calendars.get.mockRejectedValue(failure(503, "backendError"));
    expect(await kindOf(findGoogleEvent(account, TEAM, "e1"))).toBe("Störung");
    api.events.get.mockRejectedValue(failure(500, "backendError"));
    expect(await kindOf(findGoogleEvent(account, TEAM, "e1"))).toBe("Störung");
    api.events.get.mockRejectedValue(failure(401, "authError"));
    expect(await kindOf(findGoogleEvent(account, TEAM, "e1"))).toBe("access");
  });

  it("ist zufrieden, wenn der Termin schon gelöscht ist, und meldet echte Fehler", async () => {
    for (const status of [404, 410]) {
      api.events.delete.mockRejectedValueOnce(Object.assign(new Error("weg"), { status }));
      await expect(cancelGoogleEvent(account, TEAM, "e1")).resolves.toBeUndefined();
    }
    expect(api.events.delete.mock.calls[0][0]).toMatchObject({ calendarId: TEAM, eventId: "e1" });
    api.events.delete.mockRejectedValue(Object.assign(new Error("Serverfehler"), { status: 500 }));
    await expect(cancelGoogleEvent(account, "primary", "e1")).rejects.toThrow("Serverfehler");
  });
});
