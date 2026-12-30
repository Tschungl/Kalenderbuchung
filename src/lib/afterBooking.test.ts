import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(async (..._args: unknown[]) => ({ eventId: "e", uid: "u", meetUrl: null })), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: unknown[]) => true) }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!hasDb)("Nach der Buchung", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, rescheduleBooking } = await import("./booking");
  const { bookedResult } = await import("./bookedResult");
  const { NO_FOLLOW_UP } = await import("./followUp");
  const { sendFollowUps } = await import("./reminders");
  const { loadEventTypeById } = await import("./slots");
  const { markNoShow } = await import("@/app/dashboard/actions");
  const { POST: stopFollowUp } = await import("@/app/api/bookings/[token]/stop-follow-up/route");
  const { createFixture, inDays } = await import("@/test/fixtures");

  let f: Awaited<ReturnType<typeof createFixture>>;
  const MIN = 60_000;
  const now = new Date("2030-03-04T12:00:00Z");
  const before = (minutes: number) => new Date(now.getTime() - minutes * MIN);
  const message = { ...NO_FOLLOW_UP, enabled: true, afterMin: 60, subject: "Danke!", text: "Es war schön.\n\nUnterlagen: https://firma.de/a", linkLabel: "Bewerten", linkUrl: "https://bewerten.de/x" };

  /** Termin von 30 Minuten, der so viele Minuten vor `now` zu Ende war */
  const ended = async (minutesAgo: number, eventTypeId: string, data: object = {}) =>
    db.booking.create({
      data: {
        organizationId: f.org.id, eventTypeId, hostId: f.hosts[0].id, startTime: before(minutesAgo + 30), endTime: before(minutesAgo), followUpAllowed: true,
        attendees: { create: [{ name: "Kim", email: "kim@example.com" }, { name: "Gast", email: "gast@example.com", isGuest: true }] },
        ...data,
      },
    });
  const send = (at = now) => sendFollowUps({ organizationId: f.org.id, now: at });
  const sent = () => mail.sendMail.mock.calls.map(([to, subject]) => `${to}: ${subject}`);
  const signedInAs = (i: number, role: "OWNER" | "MEMBER") => session.requireMember.mockResolvedValue({ org: f.org, user: f.hosts[i], membership: { role } });
  const mark = (id: string, missed: boolean) => {
    const data = new FormData();
    data.set("id", id);
    data.set("missed", missed ? "1" : "0");
    return markNoShow(null, data);
  };

  beforeAll(async () => {
    f = await createFixture("danach", 2);
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.eventType.deleteMany({ where: { organizationId: f.org.id } });
    vi.clearAllMocks();
  });

  it("schreibt dem Kunden genau einmal, sobald die Zeit gekommen ist", async () => {
    const et = await f.eventType({ followUp: message });
    const booking = await ended(60, et.id);
    expect(await send(before(1))).toBe(0);
    expect((await Promise.all([send(), send(), send()])).reduce((a, b) => a + b)).toBe(1);
    expect(sent()).toEqual(["kim@example.com: Danke!"]);
    const [, , text, html, options] = mail.sendMail.mock.calls[0] as [string, string, string, string, unknown];
    expect(text).toContain("Es war schön.\n\nUnterlagen: https://firma.de/a");
    expect(text).toContain("Bewerten: https://bewerten.de/x");
    expect(text).toContain("weil Sie ihr bei der Buchung zugestimmt haben");
    expect(html).toMatch(/Unterlagen: <a href="https:\/\/firma\.de\/a"[^>]*>https:\/\/firma\.de\/a<\/a>/);
    expect(JSON.stringify([options, mail.sendMail.mock.calls[0]])).toContain(f.hosts[0].email);
    expect(await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).toMatchObject({ followUpSentAt: now });
    expect(await send(new Date(now.getTime() + 5 * MIN))).toBe(0);
  });

  it("holt eine verpasste Nachricht noch einige Stunden lang nach, aber nicht Tage später", async () => {
    const et = await f.eventType({ followUp: message });
    await ended(60 + 5 * 60, et.id);
    await ended(60 + 7 * 60, et.id);
    expect(await send()).toBe(1);
  });

  it("lässt alle aus, die keine bekommen sollen", async () => {
    const et = await f.eventType({ followUp: message });
    await ended(60, et.id, { followUpAllowed: false });
    await ended(61, et.id, { noShowAt: now });
    await ended(62, et.id, { calendarGoneAt: now });
    await ended(63, et.id, { anonymizedAt: now });
    await ended(64, et.id, { status: "CANCELLED" });
    await ended(65, et.id, { status: "PENDING" });
    const off = await f.eventType({ followUp: { ...message, enabled: false } });
    await ended(60, off.id);
    await ended(60, (await f.eventType()).id);
    const deleted = await f.eventType({ followUp: message, archivedAt: now });
    await ended(60, deleted.id);
    expect(await send()).toBe(0);
    expect(sent()).toEqual([]);
  });

  it("fragt nur nach Zustimmung, wenn der Meeting-Typ das verlangt, und nimmt je Meeting-Typ den eigenen Text", async () => {
    const [a, b, c] = [
      await f.eventType({ followUp: { ...message, askFirst: false, subject: "A" } }),
      await f.eventType({ followUp: { ...message, askFirst: false, subject: "B" } }),
      await f.eventType({ followUp: { ...message, afterMin: 1440, subject: "C" } }),
    ];
    await ended(60, a.id, { followUpAllowed: false });
    await ended(60, b.id, { followUpAllowed: false, language: "EN" });
    await ended(1440, c.id);
    await ended(60, c.id);
    expect(await send()).toBe(3);
    expect(sent().sort()).toEqual(["kim@example.com: A", "kim@example.com: B", "kim@example.com: C"]);
    const text = (subject: string) => String(mail.sendMail.mock.calls.find((call) => call[1] === subject)![2]);
    expect(text("A")).not.toContain("zugestimmt");
    expect(text("B")).toMatch(/^(Hello|Hi|Dear) Kim/);
  });

  it("merkt sich die Zustimmung beim Buchen und Verschieben, bis der Kunde sie zurücknimmt", async () => {
    const et = (await loadEventTypeById((await f.eventType({ followUp: message })).id))!;
    const customer = { name: "Kim", email: "kim@example.com", timeZone: "UTC", guests: [] };
    expect((await createBooking(et, { ...customer, start: inDays(3, "08:00") })).followUpAllowed).toBe(false);
    const booking = await createBooking(et, { ...customer, start: inDays(3, "10:00"), followUpAllowed: true });
    const moved = await rescheduleBooking(booking.manageToken, inDays(4, "10:00"));
    expect(moved.followUpAllowed).toBe(true);
    const stop = (token: string) => stopFollowUp(new Request("http://localhost/x?lang=en", { method: "POST" }), { params: Promise.resolve({ token }) });
    expect((await stop("falsch")).status).toBe(404);
    expect((await stop(moved.manageToken)).status).toBe(200);
    expect(await db.booking.findUniqueOrThrow({ where: { id: moved.id } })).toMatchObject({ followUpAllowed: false, status: "CONFIRMED" });
  });

  it("verrät Hinweise und nächste Seite erst mit der Buchung, beim Verschieben geht es nicht weiter", async () => {
    const values = { customerNote: "Türcode 4711", redirectUrl: "https://firma.de/danke" };
    const et = (await loadEventTypeById((await f.eventType(values)).id))!;
    const customer = { name: "Kim", email: "kim@example.com", timeZone: "UTC", guests: [] };
    const booking = await createBooking(et, { ...customer, start: inDays(3, "10:00") });
    expect(bookedResult(booking)).toMatchObject({ note: "Türcode 4711", continueAt: "https://firma.de/danke" });
    const event = google.createGoogleEvent.mock.calls[0].find((arg) => typeof arg === "object" && arg !== null && "description" in arg);
    expect(event).toMatchObject({ description: expect.stringContaining("Türcode 4711") });
    expect(bookedResult(await rescheduleBooking(booking.manageToken, inDays(4, "10:00")))).toMatchObject({ note: "Türcode 4711", continueAt: null });
    const asked = (await loadEventTypeById((await f.eventType({ ...values, requiresConfirmation: true })).id))!;
    const request = await createBooking(asked, { ...customer, start: inDays(5, "10:00") });
    expect(bookedResult(request)).toMatchObject({ pending: true, note: null, continueAt: "https://firma.de/danke" });
    expect(mail.sendMail.mock.calls.filter(([to]) => to === "kim@example.com").map(([, , text]) => String(text).includes("4711"))).toEqual([true, true, false]);
  });

  it("vermerkt, wer nicht erschienen ist, und meldet es den Webhooks", async () => {
    const et = await f.eventType({ followUp: message });
    const [past, future] = [await ended(60, et.id, { startTime: inDays(-1, "10:00"), endTime: inDays(-1, "10:30") }), await ended(60, et.id, { startTime: inDays(1, "10:00"), endTime: inDays(1, "10:30") })];
    const hook = await db.webhook.create({ data: { organizationId: f.org.id, url: "https://hook.example/", secret: "s", events: ["booking.no_show"], active: true } });
    const events = async () => (await db.job.findMany({ where: { organizationId: f.org.id, kind: "webhook" }, orderBy: { id: "asc" } })).map((j) => (j.payload as { data: { id: string; noShow: boolean } }).data);
    const state = async (id: string) => (await db.booking.findUniqueOrThrow({ where: { id } })).noShowAt;

    signedInAs(1, "MEMBER");
    expect(await mark(past.id, true)).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    signedInAs(0, "MEMBER");
    expect(await mark(future.id, true)).toMatchObject({ ok: false, message: expect.stringContaining("schon begonnen") });
    expect(await state(future.id)).toBeNull();
    await Promise.all([mark(past.id, true), mark(past.id, true)]);
    expect(await state(past.id)).toBeInstanceOf(Date);
    expect(await events()).toMatchObject([{ id: past.id, noShow: true }]);
    await mark(past.id, false);
    expect(await state(past.id)).toBeNull();
    expect(await events()).toMatchObject([{ noShow: true }, { noShow: false }]);
    await db.webhook.delete({ where: { id: hook.id } });
  });
});
