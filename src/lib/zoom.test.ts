import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { decryptSecret } from "@/lib/security/crypto";
import { calendarAccount } from "@/test/fixtures";

const hasDb = !!process.env.DATABASE_URL;
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async (input: { withMeet: boolean; location?: string }) => ({
    eventId: `evt_${Math.random()}`,
    meetUrl: input.withMeet ? "https://meet.example/x" : null,
  })),
  cancelGoogleEvent: vi.fn(async () => undefined),
}));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (_to: string, _subject: string, _text: string) => undefined) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));

describe.skipIf(!hasDb)("Zoom und Teams als Ort", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, cancelBooking } = await import("./booking");
  const { planConference } = await import("./conference");
  const { createZoomMeeting, disconnectZoom, keepZoomConnected } = await import("./zoom");
  const { loadEventTypeById } = await import("./slots");
  const google = await import("@/lib/google");
  const suffix = Date.now().toString(36);
  let orgId = "";
  let userId = "";
  let etId = "";
  const day = new Date(Date.now() + 16 * 86400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  const at = (h: number) => new Date(`${day.toISOString().slice(0, 10)}T${String(h).padStart(2, "0")}:00:00Z`);
  const meeting = { topic: "T", start: at(9), durationMin: 30, timeZone: "UTC", seed: "x" };

  const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/users/me/meetings") && init?.method === "POST") {
      return new Response(JSON.stringify({ id: 81234567890, join_url: "https://zoom.us/j/81234567890" }), { status: 201 });
    }
    if (u.includes("/meetings/81234567890") && init?.method === "DELETE") return new Response(null, { status: 204 });
    if (u.endsWith("/oauth/token")) {
      return new Response(JSON.stringify({ access_token: "neu", refresh_token: "r2", expires_in: 3600 }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  });

  beforeAll(async () => {
    process.env.ZOOM_CLIENT_ID = "id";
    process.env.ZOOM_CLIENT_SECRET = "secret";
    vi.stubGlobal("fetch", fetchMock);
    const all = { start: "06:00", end: "20:00" };
    const user = await db.user.create({
      data: {
        name: "Zoomerin",
        email: `zoom-${suffix}@example.com`,
        schedule: { create: { timeZone: "UTC", weekly: { "1": [all], "2": [all], "3": [all], "4": [all], "5": [all] } } },
        accounts: { create: calendarAccount(suffix) },
      },
    });
    userId = user.id;
    const org = await db.organization.create({ data: { name: "Zoom", slug: `zoom-${suffix}`, memberships: { create: { userId, role: "OWNER" } } } });
    orgId = org.id;
    const et = await db.eventType.create({
      data: { organizationId: org.id, slug: "z", title: "Zoom-Call", minNoticeMin: 0, locationType: "ZOOM", hosts: { create: { userId } } },
    });
    etId = et.id;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await db.organization.delete({ where: { id: orgId } });
    await db.user.delete({ where: { id: userId } });
  });

  it("nimmt ohne Zoom-Verbindung den festen Link", async () => {
    expect(await planConference({ locationType: "ZOOM", locationValue: "https://zoom.us/j/111" }, userId, meeting)).toMatchObject({
      withMeet: false,
      meetingUrl: "https://zoom.us/j/111",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Teams bei Google-Gastgeber: fester Link, kein Meet", async () => {
    const plan = await planConference({ locationType: "MS_TEAMS", locationValue: "https://teams.microsoft.com/l/abc" }, userId, meeting);
    expect(plan).toMatchObject({ withMeet: false, meetingUrl: "https://teams.microsoft.com/l/abc" });
  });

  it("legt mit Zoom-Verbindung ein Meeting an und löscht es bei Absage", async () => {
    // abgelaufenes Token: wird vorher erneuert
    await db.zoomConnection.create({
      data: { userId, zoomUserId: "z1", accessToken: "alt", refreshToken: "r1", expiresAt: new Date(Date.now() - 1000) },
    });
    const et = (await loadEventTypeById(etId))!;
    const booking = await createBooking(et, { start: at(10), name: "Kunde", email: "k@example.com", timeZone: "UTC", guests: [] });
    expect(booking.meetingUrl).toBe("https://zoom.us/j/81234567890");
    expect(booking.zoomMeetingId).toBe("81234567890");
    const calInput = vi.mocked(google.createGoogleEvent).mock.calls.at(-1)![2];
    expect(calInput).toMatchObject({ withMeet: false, location: "https://zoom.us/j/81234567890" });
    expect(calInput.description).toContain("Zoom: https://zoom.us/j/81234567890");
    const conn = await db.zoomConnection.findUnique({ where: { userId } });
    expect(conn?.accessToken).toMatch(/^enc1:/); // verschlüsselt gespeichert
    expect(decryptSecret(conn?.accessToken)).toBe("neu");

    await cancelBooking(booking.manageToken);
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes("/meetings/81234567890") && i?.method === "DELETE")).toBe(true);
  });

  describe("wenn das gespeicherte Token nicht mehr gilt", () => {
    /** Zoom antwortet auf diese Adresse einmalig oder dauerhaft anders als sonst */
    const zoomSays = (path: string, status: number, body: unknown, times = Infinity) => {
      const usual = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url, init) =>
        String(url).endsWith(path) && times-- > 0 ? new Response(JSON.stringify(body), { status }) : usual(url, init),
      );
      onTestFinished(() => void fetchMock.mockImplementation(usual));
    };
    const calls = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)).length;
    const connect = (validMs: number, tokens = { accessToken: "alt", refreshToken: "r1" }) => {
      const data = { zoomUserId: "z1", ...tokens, expiresAt: new Date(Date.now() + validMs) };
      return db.zoomConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    };
    const connected = () => db.zoomConnection.findUnique({ where: { userId } });
    const book = async (h: number) =>
      createBooking((await loadEventTypeById(etId))!, { start: at(h), name: "Kunde", email: "k@example.com", timeZone: "UTC", guests: [] });
    const mailsToHost = (about = "Zoom ist nicht mehr verbunden") => mail.sendMail.mock.calls.filter(([to, subject]) => to.startsWith("zoom-") && subject.includes(about));
    const REFUSED = { reason: "Invalid Token!", error: "invalid_request" };

    beforeEach(() => {
      fetchMock.mockClear();
      mail.sendMail.mockClear();
    });

    it("erneuern es mehrere gleichzeitige Buchungen nur einmal, denn Zoom nimmt es nur einmal an", async () => {
      await connect(-1000);
      const meetings = await Promise.all(Array.from({ length: 5 }, () => createZoomMeeting(userId, meeting)));
      expect(meetings).toHaveLength(5);
      expect(calls("/oauth/token")).toBe(1);
      expect(decryptSecret((await connected())!.refreshToken)).toBe("r2");
    });

    it("klappt die Buchung ohne Zoom-Meeting, und der Gastgeber erfährt es einmal", async () => {
      await connect(-1000);
      zoomSays("/oauth/token", 400, REFUSED);
      const booking = await book(11);
      expect(booking).toMatchObject({ status: "CONFIRMED", meetingUrl: null, zoomMeetingId: null });
      expect(await connected()).toBeNull();
      await book(12);
      expect(mailsToHost()).toHaveLength(1);
      expect(calls("/oauth/token")).toBe(1);
    });

    it("genauso, wenn jemand den Zugriff bei Zoom entzogen hat", async () => {
      await connect(3600_000);
      zoomSays("/users/me/meetings", 401, { code: 124, message: "Invalid access token." });
      zoomSays("/oauth/token", 400, REFUSED);
      expect(await book(13)).toMatchObject({ status: "CONFIRMED", meetingUrl: null });
      expect(await connected()).toBeNull();
      expect(mailsToHost()).toHaveLength(1);
    });

    it("genauso nach einem neuen ENCRYPTION_KEY, und Trennen geht auch dann", async () => {
      const unreadable = { accessToken: `enc1:${"A".repeat(60)}`, refreshToken: `enc1:${"B".repeat(60)}` };
      await connect(3600_000, unreadable);
      expect(await book(14)).toMatchObject({ status: "CONFIRMED", meetingUrl: null });
      expect(mailsToHost()).toHaveLength(1);
      expect(calls("/oauth/token")).toBe(0);
      await connect(3600_000, unreadable);
      await disconnectZoom(userId);
      expect(await connected()).toBeNull();
    });

    it("holt es ein neues, wenn Zoom es vor der Zeit ablehnt", async () => {
      await connect(3600_000);
      zoomSays("/users/me/meetings", 401, { code: 124, message: "Access token is expired." }, 1);
      expect(await createZoomMeeting(userId, meeting)).toMatchObject({ meetingId: "81234567890" });
      expect(calls("/oauth/token")).toBe(1);
    });

    it("verfällt es nicht, auch wenn monatelang kein Termin über Zoom läuft", async () => {
      await connect(-29 * 86400_000);
      await keepZoomConnected();
      expect(calls("/oauth/token")).toBe(0);
      await connect(-31 * 86400_000);
      await keepZoomConnected();
      expect(calls("/oauth/token")).toBe(1);
      expect(decryptSecret((await connected())!.refreshToken)).toBe("r2");
    });

    it("bleibt die Verbindung bei einer Störung von Zoom bestehen", async () => {
      await connect(-1000);
      zoomSays("/oauth/token", 503, {});
      await expect(createZoomMeeting(userId, meeting)).rejects.toThrow("503");
      expect(await connected()).not.toBeNull();
      expect(mailsToHost()).toHaveLength(0);
    });

    it("verhindert auch eine Störung keine Buchung, und der Gastgeber bekommt eine Mail statt vieler", async () => {
      await connect(3600_000);
      zoomSays("/users/me/meetings", 429, { code: 429, message: "You have exceeded the daily rate limit (100)" });
      expect(await book(15)).toMatchObject({ status: "CONFIRMED", meetingUrl: null, zoomMeetingId: null });
      expect(calls("/users/me/meetings")).toBe(3);
      expect(await book(16)).toMatchObject({ status: "CONFIRMED", meetingUrl: null });
      expect(await connected()).not.toBeNull();
      expect(mailsToHost("Zoom-Link fehlt")).toHaveLength(1);
      expect(mailsToHost("Zoom-Link fehlt")[0][2]).toContain("Zoom meldet: You have exceeded the daily rate limit (100)");
    });

    it("weist Zoom eine Anfrage wegen zu vieler ab, klappt es beim nächsten Versuch", async () => {
      await connect(3600_000);
      zoomSays("/users/me/meetings", 429, {}, 1);
      expect(await book(17)).toMatchObject({ meetingUrl: "https://zoom.us/j/81234567890" });
      expect(mailsToHost("Zoom-Link fehlt")).toHaveLength(0);
    });
  });
});
