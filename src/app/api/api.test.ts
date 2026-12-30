import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { freeSolution, newTask } from "@/lib/security/botCheck";
import { RULES, resetRateLimits } from "@/lib/security/rateLimit";
import { calendarAccount } from "@/test/fixtures";

const hasDb = !!process.env.DATABASE_URL;
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "ev", meetUrl: "https://meet.example/abc" })),
  cancelGoogleEvent: vi.fn(async () => {}),
}));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
// Die Warteschlange gilt für die ganze Datenbank, die sich gleichzeitig laufende Tests teilen
const jobs = vi.hoisted(() => ({ runDueJobs: vi.fn(async () => 2) }));
vi.mock("@/lib/jobs", async (orig) => ({ ...(await orig<typeof import("@/lib/jobs")>()), ...jobs }));
// Genauso der Kalenderabgleich: Er sähe sonst auch die Termine der anderen Tests durch
const calendars = vi.hoisted(() => ({ askAboutDeclined: vi.fn(async () => 0), askAboutGone: vi.fn(async () => 0), syncCalendars: vi.fn(async () => 0) }));
vi.mock("@/lib/calendarSync", async (orig) => ({ ...(await orig<typeof import("@/lib/calendarSync")>()), ...calendars }));

describe.skipIf(!hasDb)("Öffentliche Schnittstellen", async () => {
  const { db } = await import("@/lib/db");
  const bookings = await import("./bookings/route");
  const slots = await import("./slots/route");
  const cron = await import("./cron/reminders/route");
  const health = await import("./health/route");
  const suffix = Date.now().toString(36);
  const org = `api-test-${suffix}`;
  let userId = "";
  let orgId = "";
  // Nächster Montag, 10 Uhr UTC
  const day = new Date(Date.now() + 86400_000);
  while (day.getUTCDay() !== 1) day.setUTCDate(day.getUTCDate() + 1);
  day.setUTCHours(10, 0, 0, 0);

  const post = (body: unknown, ip = "198.51.100.1") =>
    bookings.POST(new Request("http://x/api/bookings", { method: "POST", body: JSON.stringify({ proof: freeSolution(), ...(body as object) }), headers: { "x-forwarded-for": ip } }), {});
  const booking = { org, event: "test", start: day.toISOString(), name: "Kim", email: `kim-${suffix}@example.com`, timeZone: "Europe/Berlin" };

  beforeAll(async () => {
    const weekly = Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, [{ start: "08:00", end: "18:00" }]]));
    userId = (await db.user.create({ data: { email: `host-${suffix}@example.com`, schedule: { create: { weekly } }, accounts: { create: calendarAccount(suffix) } } })).id;
    const created = await db.organization.create({
      data: { name: "API", slug: org, maxOpenPerCustomer: null, eventTypes: { create: { slug: "test", title: "Test", minNoticeMin: 0, hosts: { create: { userId } } } } },
    });
    orgId = created.id;
  });
  beforeEach(resetRateLimits);
  afterAll(async () => {
    await db.organization.delete({ where: { id: orgId } });
    await db.user.delete({ where: { id: userId } });
  });

  it("bucht und verrät bei Fehlern, was nicht stimmt", async () => {
    const bad = await post({ ...booking, timeZone: "Mars/Olympus" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toContain("Zeitzone");
    expect(await db.booking.count({ where: { organizationId: orgId } })).toBe(0); // nichts halb angelegt
    const ok = await post(booking);
    expect(ok.status).toBe(200);
    expect((await ok.json()).manageToken).toMatch(/^[\w-]{24,}$/);
    expect((await post(booking)).status).toBe(409);
  });

  it("bucht nur einmal, wenn dasselbe Formular mehrmals ankommt", async () => {
    const form = { ...booking, start: new Date(day.getTime() + 86400_000).toISOString(), key: "0123456789abcdef0123456789abcdef" };
    const tokens = await Promise.all([post(form), post(form), post(form, "198.51.100.2")].map(async (res) => (await (await res).json()).manageToken));
    expect(tokens[0]).toMatch(/^[\w-]{24,}$/);
    expect(tokens).toEqual([tokens[0], tokens[0], tokens[0]]);
    // Jemand anderes oder ein neues Formular: Die Zeit ist vergeben
    expect((await post({ ...form, email: `lea-${suffix}@example.com` })).status).toBe(409);
    expect((await post({ ...form, key: "fedcba9876543210fedcba9876543210" })).status).toBe(409);
    expect((await post({ ...form, key: "kurz" })).status).toBe(400);
  });

  it("antwortet und schreibt in der Sprache, die der Kunde gerade sieht", async () => {
    const cancel = await import("./bookings/[token]/cancel/route");
    const send = (query: string, change: object, headers = {}) =>
      bookings.POST(new Request(`http://x/api/bookings${query}`, { method: "POST", body: JSON.stringify({ ...booking, proof: freeSolution(), ...change }), headers }), {});
    const error = async (res: Promise<Response>) => (await (await res).json()).error;
    expect(await error(send("?lang=en", { email: "kim" }))).toBe("Please check your details: Email");
    expect(await error(send("?lang=en", { event: "gibt-es-nicht" }))).toBe("This appointment can no longer be booked.");

    const at = (hour: number) => ({ start: new Date(day.getTime() + hour * 3600_000).toISOString() });
    const booked = async (res: Promise<Response>) => db.booking.findUniqueOrThrow({ where: { manageToken: (await (await res).json()).manageToken } });
    const english = await booked(send("?lang=en", at(1)));
    expect(english.language).toBe("EN");
    // Ohne Angabe gilt die Einstellung, erst wenn dort keine Sprache feststeht, der Browser
    expect((await booked(send("", at(2), { "accept-language": "en-US" }))).language).toBe("DE");
    await db.organization.update({ where: { id: orgId }, data: { language: null } });
    expect((await booked(send("", at(3), { "accept-language": "en-US" }))).language).toBe("EN");
    await db.organization.update({ where: { id: orgId }, data: { language: "DE" } });

    const cancelIt = (token: string) => cancel.POST(new Request("http://x/api/bookings/x/cancel?lang=en", { method: "POST", body: "{}" }), { params: Promise.resolve({ token }) });
    expect((await cancelIt(english.manageToken)).status).toBe(200);
    expect(await error(cancelIt("gibt-es-nicht"))).toBe("Appointment not found.");
    for (let i = 0; i < RULES.booking.limit; i++) await send("?lang=en", { event: "x", email: `x${i}@example.com` });
    expect(await error(send("?lang=en", {}))).toContain("a lot of requests");
  });

  it("bremst Massenbuchungen pro Anschluss und pro E-Mail", async () => {
    const unknown = { ...booking, event: "gibt-es-nicht" };
    for (let i = 0; i < RULES.bookingEmail.limit; i++) expect((await post(unknown, `203.0.113.${i}`)).status).toBe(404);
    expect((await post(unknown, "203.0.113.200")).status).toBe(429); // gleiche E-Mail, andere Anschlüsse
    // Auch als Gast lässt sich niemand mit Einladungen überschütten
    const invite = (i: number) => post({ ...unknown, email: `x${i}@example.com`, guests: [{ email: "opfer@example.com" }] }, `203.0.114.${i}`);
    for (let i = 0; i < RULES.bookingEmail.limit; i++) expect((await invite(i)).status).toBe(404);
    expect((await invite(100)).status).toBe(429);
    resetRateLimits();
    for (let i = 0; i < RULES.booking.limit; i++) await post({});
    expect((await post(booking)).status).toBe(429);
  });

  it("bucht nur mit einer gelösten Aufgabe, und jede gilt für eine Buchung", async () => {
    const form = { ...booking, start: new Date(day.getTime() + 2 * 86400_000).toISOString(), key: "00112233445566778899aabbccddeeff", proof: freeSolution() };
    for (const proof of [undefined, "", "unsinn", newTask(), `${newTask()}~0.0.0.0.0.0.0.0`]) {
      const res = await post({ ...form, proof });
      expect([res.status, (await res.json()).error]).toEqual([403, expect.stringContaining("Sicherheitsprüfung")]);
    }
    expect((await post({ ...form, proof: 5 })).status).toBe(400);
    expect((await post(form)).status).toBe(200);
    // Ging die Antwort verloren, schickt der Browser genau dasselbe noch einmal
    expect((await post(form)).status).toBe(200);
    expect((await post({ ...form, start: new Date(day.getTime() + 2 * 86400_000 + 3600_000).toISOString() })).status).toBe(403);
    const { GET } = await import("./check/route");
    const res = await GET(new Request("http://x/api/check"), {});
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json()).task).toMatch(/^\w+\.15\./);
  });

  it("begrenzt offene Termine je E-Mail-Adresse", async () => {
    await db.organization.update({ where: { id: orgId }, data: { maxOpenPerCustomer: 1 } });
    const at = (hour: number) => ({ ...booking, email: `lea-${suffix}@example.com`, start: new Date(day.getTime() + (3 * 24 + hour) * 3600_000).toISOString() });
    expect((await post(at(0))).status).toBe(200);
    const res = await post(at(1));
    expect([res.status, (await res.json()).error]).toEqual([403, expect.stringContaining("höchstens ein offener Termin")]);
    await db.organization.update({ where: { id: orgId }, data: { maxOpenPerCustomer: null } });
    expect((await post(at(1))).status).toBe(200);
  });

  it("liefert freie Zeiten nur für sinnvolle Zeiträume", async () => {
    const get = (from: string, to: string) => slots.GET(new Request(`http://x/api/slots?org=${org}&event=test&from=${from}&to=${to}`));
    const from = new Date(day.getTime() - 3600_000).toISOString();
    const res = await get(from, new Date(day.getTime() + 3600_000).toISOString());
    expect(res.status).toBe(200);
    expect((await res.json()).starts.length).toBeGreaterThan(0);
    expect((await get("1", "2")).status).toBe(400);
    expect((await get(from, new Date(day.getTime() + 90 * 86400_000).toISOString())).status).toBe(400);
  });

  it("bucht die gewählte Länge und lehnt andere ab", async () => {
    await db.eventType.create({ data: { organizationId: orgId, slug: "wahl", title: "Wahl", durationMin: 30, moreDurations: [60], minNoticeMin: 0, hosts: { create: { userId } } } });
    const at = (hours: number) => new Date(day.getTime() + (7 * 24 + hours) * 3600_000).toISOString();
    const send = (hours: number, duration?: unknown) => post({ ...booking, event: "wahl", start: at(hours), duration });
    const minutes = async (res: Response) => {
      const { startTime, endTime } = await db.booking.findUniqueOrThrow({ where: { manageToken: (await res.json()).manageToken } });
      return (endTime.getTime() - startTime.getTime()) / 60_000;
    };
    expect(await minutes(await send(0, 60))).toBe(60);
    expect(await minutes(await send(1))).toBe(30);
    const gone = await send(3, 45);
    expect([gone.status, (await gone.json()).error]).toEqual([400, expect.stringContaining("Dauer")]);
    for (const duration of ["60", 0, 1e9, null]) expect((await send(3, duration)).status).toBe(400);
  });

  it("schützt den Erinnerungs-Aufruf und meldet den Zustand der App", async () => {
    vi.stubEnv("CRON_SECRET", "richtig-richtig-richtig");
    const call = (secret?: string) =>
      cron.POST(new Request("http://x", { method: "POST", headers: secret ? { authorization: `Bearer ${secret}` } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call("falsch")).status).toBe(401);
    expect(await (await call("richtig-richtig-richtig")).json()).toMatchObject({ retried: 2 });
    expect(calendars.syncCalendars).toHaveBeenCalledOnce();
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("")).status).toBe(401);
    vi.unstubAllEnvs();
    expect((await health.GET()).status).toBe(200);
  });
});
