import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teamTexts } from "@/lib/texts/team";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn(), findGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const zoom = vi.hoisted(() => ({ hasZoom: vi.fn(), createZoomMeeting: vi.fn(), deleteZoomMeeting: vi.fn() }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/zoom", () => zoom);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const MIN = 60_000;
const HOUR = 60 * MIN;

describe.skipIf(!hasDb)("Abgleich mit dem Kalender", async () => {
  const { db } = await import("@/lib/db");
  const { cancelBooking, createBooking } = await import("./booking");
  const { askAboutDeclined, askAboutGone, syncCalendars } = await import("./calendarSync");
  const { CalendarProblem } = await import("./calendarProblems");
  const { sendDueReminders } = await import("./reminders");
  const { loadEventTypeById } = await import("./slots");
  const { cancelBookingFromDashboard, keepBooking, keepDeclinedBooking, restoreBooking } = await import("@/app/dashboard/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  /** Was gerade im Kalender steht. Fehlt ein Termin, wurde er dort gelöscht. */
  const calendar = new Map<string, { start: Date | null; end: Date | null; changedAt: Date | null; declined?: string[] }>();
  let hook: string;

  const stored = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { reminders: true } });
  const book = async (start: Date, data: Parameters<typeof f.eventType>[0] = {}, guests: string[] = []) => {
    const et = (await loadEventTypeById((await f.eventType(data)).id))!;
    const booking = await createBooking(et, { name: "Kundin", email: "kundin@example.com", timeZone: "UTC", guests, start });
    mail.sendMail.mockClear();
    return booking;
  };
  const move = (id: string, start: Date, minutes = 30, changedAt = new Date(Date.now() - HOUR)) =>
    calendar.set(id, { start, end: new Date(start.getTime() + minutes * MIN), changedAt });
  /** Was die Eingeladenen in ihren eigenen Kalendern geantwortet haben */
  const answer = (id: string, ...declined: string[]) => calendar.set(id, { ...calendar.get(id)!, declined });
  /** Der Abgleich, so wie er nach dieser Zeit liefe */
  const later = (ms: number) => ({ organizationId: f.org.id, now: new Date(Date.now() + ms) });
  const syncIn = (ms: number) => syncCalendars(later(ms));
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address);
  const hooks = async () => (await db.job.findMany({ where: { organizationId: f.org.id, kind: "webhook" }, orderBy: { id: "asc" } })).map((j) => j.payload as { event: string; data: unknown });
  const submit = (action: typeof keepBooking, id: string, more: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ id, ...more })) form.set(name, value);
    return action(null, form);
  };

  beforeAll(async () => {
    f = await createFixture("abgleich", 2);
    hook = (await db.webhook.create({ data: { organizationId: f.org.id, url: "https://hook.example/", secret: "s", events: ["booking.created", "booking.cancelled", "booking.rescheduled"], active: false } })).id;
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendar.clear();
    vi.clearAllMocks();
    let n = 0;
    google.createGoogleEvent.mockImplementation(async (_account, _calendar, { start, end, withMeet }: { start: Date; end: Date; withMeet: boolean }) => {
      const eventId = `evt-${++n}`;
      calendar.set(eventId, { start, end, changedAt: null });
      return { eventId, meetUrl: withMeet ? `https://meet.example/${n}` : null, uid: `uid-${n}` };
    });
    google.findGoogleEvent.mockImplementation(async (_account, _calendar, id: string) => calendar.get(id) ?? null);
    session.requireMember.mockResolvedValue({ org: f.org, user: f.hosts[0], membership: { role: "OWNER" } });
  });

  it("sieht umso öfter nach, je näher ein Termin rückt", async () => {
    const inAbout20Hours = new Date(Math.ceil(Date.now() / HOUR + 20) * HOUR);
    const [soon, week, far] = [await book(inAbout20Hours), await book(inDays(4, "10:00")), await book(inDays(20, "10:00"))];
    const lookedAt = async (ms: number) => {
      google.findGoogleEvent.mockClear();
      await syncIn(ms);
      return google.findGoogleEvent.mock.calls.map((c) => c[2]).sort();
    };
    expect(await lookedAt(9 * MIN)).toEqual([]);
    expect(await lookedAt(11 * MIN)).toEqual([soon.googleEventId]);
    expect(await lookedAt(12 * MIN)).toEqual([]);
    // Der zweite wäre erst in einer guten Minute dran und kommt gleich mit
    expect(await lookedAt(59 * MIN)).toEqual([soon.googleEventId, week.googleEventId]);
    expect(await lookedAt(13 * HOUR)).toEqual([soon.googleEventId, week.googleEventId, far.googleEventId]);
  });

  it("sieht bei fernen Terminen alle sechs Stunden nach", async () => {
    const far = await book(inDays(20, "10:00"));
    answer(far.googleEventId!, "kundin@example.com");
    expect(await syncIn(5.9 * HOUR)).toBe(0);
    expect(google.findGoogleEvent).not.toHaveBeenCalled();
    expect(await syncIn(6.1 * HOUR)).toBe(1);
  });

  it("übernimmt eine neue Zeit aus dem Kalender und sagt allen Bescheid", async () => {
    await db.webhook.update({ where: { id: hook }, data: { active: true } });
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [2880, 60] } });
    const booking = await book(inDays(3, "10:00"), {}, ["gast@example.com"]);
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    await db.reminderLog.create({ data: { bookingId: booking.id, offsetMin: 60 } });
    move(booking.googleEventId!, inDays(1, "15:00"), 45);

    expect(await syncIn(2 * HOUR)).toBe(1);
    await db.webhook.update({ where: { id: hook }, data: { active: false } });
    const now = await stored(booking.id);
    expect(now).toMatchObject({ status: "CONFIRMED", startTime: inDays(1, "15:00"), endTime: new Date(inDays(1, "15:00").getTime() + 45 * MIN), manageToken: booking.manageToken });
    // An die neue Zeit wird erinnert. Zwei Tage vorher ist schon vorbei.
    expect(now.reminders.map((r) => r.offsetMin)).toEqual([2880]);
    expect(mailTo("kundin@example.com")[0][1]).toContain("Verschoben");
    expect(mailTo("gast@example.com")[0][2]).not.toContain("separaten Mail");
    expect(mailTo(f.hosts[0].email)[0][2]).toContain("im Kalender verschoben");
    const { readActivity } = await import("@/lib/activity");
    expect(await readActivity({ bookingId: booking.id }, 10, "UTC", teamTexts("DE"))).toMatchObject([{ userId: null, who: "Im Kalender", text: expect.stringMatching(/^wurde der Termin vom .+ um 10:00 Uhr auf den .+ um 15:00 Uhr verschoben$/) }]);
    expect(await hooks()).toEqual([
      expect.objectContaining({ event: "booking.rescheduled", data: { from: { id: booking.id, start: booking.startTime.toISOString() }, to: { id: booking.id, start: inDays(1, "15:00").toISOString() } } }),
    ]);

    mail.sendMail.mockClear();
    expect(await syncIn(4 * HOUR)).toBe(0);
    expect(mail.sendMail).not.toHaveBeenCalled();
  });

  it("wartet ab, solange im Kalender noch geschoben wird", async () => {
    const booking = await book(inDays(3, "10:00"));
    const seenAt = Date.now() + 2 * HOUR;
    move(booking.googleEventId!, inDays(3, "12:00"), 30, new Date(seenAt - MIN));
    expect(await syncIn(2 * HOUR)).toBe(0);
    expect((await stored(booking.id)).startTime).toEqual(inDays(3, "10:00"));
    move(booking.googleEventId!, inDays(3, "13:00"), 30, new Date(seenAt));
    expect(await syncIn(2 * HOUR + 6 * MIN)).toBe(1);
    expect((await stored(booking.id)).startTime).toEqual(inDays(3, "13:00"));
    expect(mailTo("kundin@example.com")).toHaveLength(1);
  });

  it("behält für sich, was niemand wissen muss", async () => {
    const [longer, held, allDay] = [await book(inDays(3, "10:00")), await book(inDays(3, "12:00")), await book(inDays(3, "14:00"))];
    move(longer.googleEventId!, inDays(3, "10:00"), 60);
    move(held.googleEventId!, inDays(-1, "12:00"));
    calendar.set(allDay.googleEventId!, { start: null, end: null, changedAt: null });
    expect(await syncIn(2 * HOUR)).toBe(2);
    expect((await stored(longer.id)).endTime).toEqual(inDays(3, "11:00"));
    expect((await stored(held.id)).startTime).toEqual(inDays(-1, "12:00"));
    expect((await stored(allDay.id)).startTime).toEqual(inDays(3, "14:00"));
    expect(mail.sendMail).not.toHaveBeenCalled();
  });

  it("fragt nach, wenn Termine im Kalender gelöscht wurden, und sagt nichts von selbst ab", async () => {
    const [first, second, third] = [await book(inDays(2, "10:00")), await book(inDays(2, "12:00")), await book(inDays(30, "10:00"))];
    calendar.clear();
    // Der dritte wäre noch lange nicht dran, wird aber gleich mit geprüft
    expect(await syncIn(2 * HOUR)).toBe(3);
    expect(mail.sendMail).not.toHaveBeenCalled();
    expect(await askAboutGone(later(2 * HOUR + 2 * MIN))).toBe(0);
    expect(await askAboutGone(later(2 * HOUR + 6 * MIN))).toBe(3);
    expect(await askAboutGone(later(2 * HOUR + 7 * MIN))).toBe(0);
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    const [to, subject, text] = mail.sendMail.mock.calls[0];
    expect([to, subject]).toEqual([f.hosts[0].email, "3 Termine sind im Kalender gelöscht"]);
    expect(text).toContain("/dashboard");
    for (const b of [first, second, third]) expect(await stored(b.id)).toMatchObject({ status: "CONFIRMED" });

    // Aus dem Papierkorb zurückgeholt: alles wie vorher
    move(first.googleEventId!, inDays(2, "10:00"));
    expect(await syncIn(4 * HOUR)).toBe(0);
    expect((await stored(first.id)).calendarGoneAt).toBeNull();
    expect((await stored(second.id)).calendarGoneAt).not.toBeNull();
  });

  it("lässt Termine in Ruhe, wenn der Kalender nicht erreichbar oder das Konto getrennt ist", async () => {
    const booking = await book(inDays(3, "10:00"));
    google.findGoogleEvent.mockRejectedValueOnce(new CalendarProblem("calendar", "weg"));
    expect(await syncIn(2 * HOUR)).toBe(0);
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    google.findGoogleEvent.mockRejectedValueOnce(new Error("503"));
    expect(await syncIn(4 * HOUR)).toBe(0);
    await db.booking.update({ where: { id: booking.id }, data: { calendarAccountId: "getrennt" } });
    expect(await syncIn(6 * HOUR)).toBe(0);
    expect(await stored(booking.id)).toMatchObject({ status: "CONFIRMED", calendarGoneAt: null, startTime: booking.startTime });
  });

  it("erinnert nicht an gelöschte Termine und nennt sonst die Zeit aus dem Kalender", async () => {
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [60] } });
    const bookings = [];
    for (const time of ["09:55", "10:00", "10:05", "10:10"]) bookings.push(await book(inDays(3, time), { durationMin: 5, slotStepMin: 5 }));
    const [stays, gone, moved, waiting] = bookings;
    const now = inDays(3, "09:20");
    calendar.delete(gone.googleEventId!);
    move(moved.googleEventId!, inDays(3, "16:00"));
    move(waiting.googleEventId!, inDays(3, "17:00"), 5, new Date(now.getTime() - MIN));
    expect(await sendDueReminders({ organizationId: f.org.id, now })).toBe(1);
    const reminders = mailTo("kundin@example.com").filter(([, subject]) => subject.includes("Erinnerung"));
    expect(reminders).toHaveLength(1);
    expect((await stored(stays.id)).reminders).toHaveLength(1);
    for (const b of [gone, moved, waiting]) expect((await stored(b.id)).reminders).toHaveLength(0);
  });

  it("sagt einen gelöschten Termin auf Wunsch ab", async () => {
    const booking = await book(inDays(3, "10:00"));
    calendar.clear();
    await syncIn(2 * HOUR);
    expect(await submit(cancelBookingFromDashboard, booking.id, { reason: "Krank" })).toMatchObject({ ok: true });
    expect((await stored(booking.id)).status).toBe("CANCELLED");
    expect(mailTo("kundin@example.com")[0][2]).toContain("Krank");
    expect(await submit(restoreBooking, booking.id)).toMatchObject({ ok: false });
  });

  it("trägt einen gelöschten Termin auf Wunsch wieder ein", async () => {
    await db.webhook.update({ where: { id: hook }, data: { active: true } });
    const booking = await book(inDays(3, "10:00"), {}, ["gast@example.com"]);
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendar.clear();
    await syncIn(2 * HOUR);
    google.createGoogleEvent.mockRejectedValueOnce(new Error("503"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await submit(restoreBooking, booking.id)).toMatchObject({ ok: false, message: expect.stringContaining("nicht im Kalender eingetragen") });
    expect(await stored(booking.id)).toMatchObject({ googleEventId: booking.googleEventId, calendarGoneAt: expect.any(Date) });

    expect(await submit(restoreBooking, booking.id)).toMatchObject({ ok: true });
    await db.webhook.update({ where: { id: hook }, data: { active: false } });
    const now = await stored(booking.id);
    expect(now).toMatchObject({ status: "CONFIRMED", calendarGoneAt: null, googleEventId: "evt-2", meetingUrl: "https://meet.example/2" });
    expect(mailTo("kundin@example.com")[0][1]).toContain("Findet statt");
    expect(mailTo("gast@example.com")).toHaveLength(1);
    expect(mailTo(f.hosts[0].email)).toHaveLength(0);
    expect(await hooks()).toEqual([]);
    expect(await submit(restoreBooking, booking.id)).toMatchObject({ ok: false });
  });

  it("behält beim Wiedereintragen das Zoom-Meeting", async () => {
    zoom.hasZoom.mockResolvedValue(true);
    zoom.createZoomMeeting.mockResolvedValue({ meetingId: "77", joinUrl: "https://zoom.example/77" });
    const booking = await book(inDays(3, "10:00"), { locationType: "ZOOM" });
    calendar.clear();
    await syncIn(2 * HOUR);
    google.createGoogleEvent.mockRejectedValueOnce(new Error("503"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    await submit(restoreBooking, booking.id);
    expect(zoom.deleteZoomMeeting).not.toHaveBeenCalled();
    await submit(restoreBooking, booking.id);
    expect(await stored(booking.id)).toMatchObject({ zoomMeetingId: "77", meetingUrl: "https://zoom.example/77", calendarGoneAt: null });
    expect(zoom.createZoomMeeting).toHaveBeenCalledTimes(1);

    // Der Meeting-Typ findet inzwischen am Telefon statt
    await db.eventType.update({ where: { id: booking.eventTypeId }, data: { locationType: "PHONE" } });
    calendar.clear();
    await syncIn(2 * HOUR);
    await submit(restoreBooking, booking.id);
    expect(await stored(booking.id)).toMatchObject({ zoomMeetingId: null, meetingUrl: null });
    expect(zoom.deleteZoomMeeting).toHaveBeenCalledWith(f.hosts[0].id, "77");
  });

  it("lässt einen Termin auf Wunsch ohne Eintrag im Kalender stattfinden", async () => {
    const booking = await book(inDays(3, "10:00"));
    calendar.clear();
    await syncIn(2 * HOUR);
    expect(await submit(keepBooking, booking.id)).toMatchObject({ ok: true });
    expect(await stored(booking.id)).toMatchObject({ status: "CONFIRMED", googleEventId: null, calendarGoneAt: null });
    expect(await syncIn(4 * HOUR)).toBe(0);
    expect(mail.sendMail).not.toHaveBeenCalled();
    await cancelBooking(booking.manageToken);
    expect(google.cancelGoogleEvent).not.toHaveBeenCalled();
  });

  it("fragt nach, wenn der Kunde in seinem eigenen Kalender absagt, und sagt nichts von selbst ab", async () => {
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [60] } });
    const booking = await book(inDays(3, "10:00"), {}, ["gast@example.com"]);
    // Sagt nur ein Gast ab, findet der Termin statt
    answer(booking.googleEventId!, "gast@example.com");
    expect(await syncIn(2 * HOUR)).toBe(0);
    answer(booking.googleEventId!, "Kundin@Example.com");
    expect(await syncIn(4 * HOUR)).toBe(1);
    expect(await stored(booking.id)).toMatchObject({ status: "CONFIRMED", googleEventId: booking.googleEventId, calendarDeclinedAt: expect.any(Date), calendarGoneAt: null });
    expect(await askAboutDeclined(later(4 * HOUR + 2 * MIN))).toBe(0);
    expect(await askAboutDeclined(later(4 * HOUR + 6 * MIN))).toBe(1);
    expect(await askAboutDeclined(later(4 * HOUR + 7 * MIN))).toBe(0);
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    const [to, subject, text] = mail.sendMail.mock.calls[0];
    expect([to, subject]).toEqual([f.hosts[0].email, expect.stringMatching(/^Vom Kunden im Kalender abgesagt: .+ mit Kundin am /)]);
    expect(text).toContain("/dashboard");
    const { readActivity } = await import("@/lib/activity");
    expect(await readActivity({ bookingId: booking.id }, 10, "UTC", teamTexts("DE"))).toMatchObject([{ who: "Im Kalender", text: expect.stringMatching(/^hat der Kunde den Termin am .+ abgesagt$/) }]);
    expect(await sendDueReminders({ organizationId: f.org.id, now: inDays(3, "09:20") })).toBe(0);
    expect(mailTo("kundin@example.com")).toHaveLength(0);
  });

  it("vergisst die Absage, wenn der Kunde wieder zusagt, und fragt bei einer neuen erneut", async () => {
    const booking = await book(inDays(3, "10:00"));
    answer(booking.googleEventId!, "kundin@example.com");
    await syncIn(2 * HOUR);
    await askAboutDeclined(later(2 * HOUR + 6 * MIN));
    answer(booking.googleEventId!);
    expect(await syncIn(4 * HOUR)).toBe(0);
    expect(await stored(booking.id)).toMatchObject({ calendarDeclinedAt: null, calendarDeclineMailedAt: null });
    expect(await submit(keepDeclinedBooking, booking.id)).toMatchObject({ ok: false });
    answer(booking.googleEventId!, "kundin@example.com");
    await syncIn(6 * HOUR);
    expect(await askAboutDeclined(later(6 * HOUR + 6 * MIN))).toBe(1);
  });

  it("fragt nicht noch einmal, wenn der Termin trotz der Absage stattfindet", async () => {
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [60] } });
    const booking = await book(inDays(3, "10:00"));
    answer(booking.googleEventId!, "kundin@example.com");
    await syncIn(2 * HOUR);
    expect(await submit(keepDeclinedBooking, booking.id)).toMatchObject({ ok: true });
    expect(await syncIn(4 * HOUR)).toBe(0);
    expect(await askAboutDeclined(later(5 * HOUR))).toBe(0);
    expect(await stored(booking.id)).toMatchObject({ status: "CONFIRMED", googleEventId: booking.googleEventId, calendarDeclinedAt: null });
    expect(await sendDueReminders({ organizationId: f.org.id, now: inDays(3, "09:20") })).toBe(1);
  });

  it("fragt nur einmal, wenn der Termin beim Kunden abgesagt und beim Gastgeber gelöscht ist", async () => {
    const booking = await book(inDays(3, "10:00"));
    answer(booking.googleEventId!, "kundin@example.com");
    await syncIn(2 * HOUR);
    calendar.clear();
    await syncIn(4 * HOUR);
    expect(await askAboutDeclined(later(5 * HOUR))).toBe(0);
    expect(await askAboutGone(later(5 * HOUR))).toBe(1);
    // Neu eingetragen gibt es eine neue Einladung, die alte Antwort zählt nicht mehr
    await submit(restoreBooking, booking.id);
    expect(await stored(booking.id)).toMatchObject({ calendarGoneAt: null, calendarDeclinedAt: null });
  });

  it("übernimmt eine neue Zeit auch dann, wenn der Kunde die alte abgesagt hatte", async () => {
    const booking = await book(inDays(3, "10:00"));
    answer(booking.googleEventId!, "kundin@example.com");
    await syncIn(2 * HOUR);
    // Der Kalender fragt den Kunden zur neuen Zeit noch einmal
    move(booking.googleEventId!, inDays(3, "15:00"));
    expect(await syncIn(4 * HOUR)).toBe(1);
    expect(await stored(booking.id)).toMatchObject({ startTime: inDays(3, "15:00"), calendarDeclinedAt: null });
  });

  it("lässt nur eigene Termine ändern, solange jemand nicht verwaltet", async () => {
    const booking = await book(inDays(3, "10:00"));
    calendar.clear();
    await syncIn(2 * HOUR);
    session.requireMember.mockResolvedValue({ org: f.org, user: f.hosts[1], membership: { role: "MEMBER" } });
    for (const action of [restoreBooking, keepBooking, keepDeclinedBooking]) expect(await submit(action, booking.id)).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    expect((await stored(booking.id)).calendarGoneAt).not.toBeNull();
  });
});
