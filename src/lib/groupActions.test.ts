import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
type Change = { summary?: string; time?: { start: Date; end: Date } };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn(), updateGoogleEvent: vi.fn(), findGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: unknown[]) => true) }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
const auth = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => auth);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const MIN = 60_000;
const HOUR = 60 * MIN;

describe.skipIf(!hasDb)("Gruppentermine als Ganzes", async () => {
  const { db } = await import("@/lib/db");
  const { appointments } = await import("./appointments");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { askAboutGone, syncCalendars } = await import("./calendarSync");
  const { groupTimes } = await import("./entry");
  const { countAppointments, takenByGroup } = await import("./group");
  const { sendDueReminders } = await import("./reminders");
  const { getStartTimes, loadEventTypeById } = await import("./slots");
  const actions = await import("@/app/dashboard/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let anna: (typeof f.hosts)[number], ben: typeof anna;
  let hook: string;
  const start = inDays(4, "10:00");
  const other = inDays(5, "15:00");
  /** Was in den Kalendern steht. Fehlt ein Termin, wurde er dort gelöscht. */
  const calendar = new Map<string, { userId: string; summary: string; start: Date; end: Date; changedAt: Date | null }>();

  const course = async (data: Parameters<typeof f.eventType>[0] = {}) => (await loadEventTypeById((await f.eventType({ title: "Yoga", seats: 4, ...data })).id))!;
  const book = (et: Awaited<ReturnType<typeof course>>, who: string, more: { start?: Date; guests?: string[] } = {}) =>
    createBooking(et, { name: who, email: `${who.toLowerCase()}@example.com`, timeZone: "UTC", guests: [], start, ...more });
  /** Ein Kurs, zu dem Kim mit Gast und Lea kommen */
  const group = async (data: Parameters<typeof course>[0] = {}) => {
    const et = await course(data);
    const bookings = [await book(et, "Kim", { guests: ["gast@example.com"] }), await book(et, "Lea")];
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    vi.clearAllMocks();
    return { et, bookings, id: bookings[0].groupId! };
  };
  const stored = (groupId: string) => db.booking.findMany({ where: { groupId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const inbox = () => mail.sendMail.mock.calls.map(([to, subject]) => `${to}: ${subject}`).sort();
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.find(([to]) => to === address)?.[2] as string | undefined;
  const hooks = async () => (await db.job.findMany({ where: { organizationId: f.org.id, kind: "webhook" }, orderBy: { id: "asc" } })).map((j) => (j.payload as { event: string }).event);
  const submit = async (action: typeof actions.keepBooking, fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    try {
      return await action(null, form);
    } catch (err) {
      return (err as { digest?: string }).digest?.split(";")[2];
    }
  };
  const later = (ms: number) => ({ organizationId: f.org.id, now: new Date(Date.now() + ms) });
  const as = (user: typeof anna, role: string) => session.requireMember.mockResolvedValue({ org: f.org, user, membership: { role } });

  beforeAll(async () => {
    f = await createFixture("gruppe-ganz", 2);
    [anna, ben] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben"][i] } })));
    hook = (await db.webhook.create({ data: { organizationId: f.org.id, url: "https://hook.example/", secret: "s", events: ["booking.cancelled", "booking.rescheduled", "booking.reassigned"], active: false } })).id;
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendar.clear();
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockResolvedValue([]);
    google.createGoogleEvent.mockImplementation(async ({ userId }: Account, _calendar, { summary, start, end, withMeet }: { summary: string; start: Date; end: Date; withMeet: boolean }) => {
      const eventId = `evt-${++n}`;
      calendar.set(eventId, { userId, summary, start, end, changedAt: null });
      return { eventId, uid: `uid-${n}`, meetUrl: withMeet ? `https://meet.example/${n}` : null };
    });
    google.updateGoogleEvent.mockImplementation(async (_account, _calendar, eventId: string, { summary, time }: Change) => {
      const entry = calendar.get(eventId);
      if (entry) Object.assign(entry, summary && { summary }, time && { start: time.start, end: time.end });
      return !!entry;
    });
    google.cancelGoogleEvent.mockImplementation(async (_account, _calendar, eventId: string) => void calendar.delete(eventId));
    google.findGoogleEvent.mockImplementation(async (_account, _calendar, eventId: string) => calendar.get(eventId) ?? null);
    auth.auth.mockResolvedValue({ user: { id: anna.id } });
    as(anna, "OWNER");
    await db.webhook.update({ where: { id: hook }, data: { active: false } });
  });

  it("sagt für alle ab: jeder Kunde bekommt eine Mail, der Kalender nur eine Löschung", async () => {
    const { id } = await group();
    as(ben, "OWNER");
    await db.webhook.update({ where: { id: hook }, data: { active: true } });
    expect(await submit(actions.cancelBookingFromDashboard, { id, reason: "Trainerin krank" })).toMatchObject({ ok: true, message: "Termin abgesagt" });
    expect((await stored(id)).map((b) => [b.status, b.closedBy, b.cancelReason])).toEqual([["CANCELLED", "HOST", "Trainerin krank"], ["CANCELLED", "HOST", "Trainerin krank"]]);
    expect(google.cancelGoogleEvent).toHaveBeenCalledTimes(1);
    expect(calendar.size).toBe(0);
    expect(inbox().map((line) => line.split(": ")[0])).toEqual(["gast@example.com", anna.email, "kim@example.com", "lea@example.com"].sort());
    expect(mailTo("lea@example.com")).toContain("Trainerin krank");
    expect(mailTo("lea@example.com")).not.toContain("Kim");
    expect(mailTo(anna.email)).toContain("Ben hat den Gruppentermin „Yoga“ abgesagt. Alle Teilnehmer wissen Bescheid.");
    expect(await hooks()).toEqual(["booking.cancelled", "booking.cancelled"]);
    // Ein zweites Mal gibt es nichts mehr abzusagen
    expect(await submit(actions.cancelBookingFromDashboard, { id })).toMatchObject({ ok: false, message: "Diesen Termin gibt es nicht mehr." });
  });

  it("verschiebt für alle: Buchungen, Links und Eintrag bleiben dieselben", async () => {
    const { et, bookings, id } = await group();
    await db.reminderLog.create({ data: { bookingId: bookings[0].id, offsetMin: 60 } });
    await db.webhook.update({ where: { id: hook }, data: { active: true } });
    expect(await submit(actions.moveBookingFromDashboard, { id, start: other.toISOString() })).toBe(`/dashboard/bookings/gruppe/${id}?verschoben=${id}`);
    const now = await stored(id);
    expect(now.map((b) => [b.id, b.manageToken, b.googleEventId, b.status])).toEqual(bookings.map((b) => [b.id, b.manageToken, b.googleEventId, "CONFIRMED"]));
    expect(now.every((b) => b.startTime.getTime() === other.getTime() && b.endTime.getTime() === other.getTime() + 30 * MIN && !b.calendarBusyUntil)).toBe(true);
    expect([...calendar.values()]).toEqual([expect.objectContaining({ start: other, summary: "Yoga (3 von 4)" })]);
    expect(google.createGoogleEvent).not.toHaveBeenCalled();
    // Anna hat es selbst getan und bekommt keine Mail
    expect(inbox()).toEqual(["gast@example.com", "kim@example.com", "lea@example.com"].map((to) => expect.stringMatching(new RegExp(`^${to}: Verschoben: Yoga am .*15:00`))));
    expect(await db.reminderLog.count({ where: { bookingId: bookings[0].id } })).toBe(0);
    expect(await hooks()).toEqual(["booking.rescheduled", "booking.rescheduled"]);
    // Zur neuen Zeit kommt noch jemand dazu
    expect((await book(et, "Mia", { start: other })).groupId).toBe(id);
  });

  it("verschiebt nicht auf eine belegte Zeit und nimmt alles zurück, wenn der Kalender streikt", async () => {
    const { bookings, id } = await group();
    await book(await course({ seats: 1, title: "Beratung" }), "Nora", { start: other });
    const move = (to: Date) => submit(actions.moveBookingFromDashboard, { id, start: to.toISOString() });
    expect(await move(other)).toMatchObject({ ok: false, message: "Du hast zu dieser Zeit schon etwas vor. Wähle eine andere." });
    expect(await move(start)).toMatchObject({ ok: false, message: expect.stringContaining("Zeit") });

    vi.spyOn(console, "error").mockImplementation(() => {});
    google.updateGoogleEvent.mockRejectedValueOnce(new Error("Google ist weg"));
    mail.sendMail.mockClear();
    expect(await move(inDays(6, "09:00"))).toMatchObject({ ok: false, message: expect.stringContaining("konnte nicht im Kalender eingetragen werden") });
    expect((await stored(id)).map((b) => [b.startTime, b.calendarBusyUntil])).toEqual(bookings.map(() => [start, null]));
    expect(inbox()).toEqual([]);
    vi.mocked(console.error).mockRestore();
  });

  it("legt beim Verschieben einen neuen Eintrag an, wenn der alte gelöscht wurde", async () => {
    const { id } = await group();
    calendar.clear();
    await submit(actions.moveBookingFromDashboard, { id, start: other.toISOString() });
    expect([...calendar.values()]).toEqual([expect.objectContaining({ start: other, summary: "Yoga (3 von 4)" })]);
    const [first, second] = await stored(id);
    expect(first.googleEventId).toBe([...calendar.keys()][0]);
    expect(second.googleEventId).toBe(first.googleEventId);
  });

  it("schlägt für die ganze Gruppe die Zeiten der jetzigen Gastgeber vor", async () => {
    const { et, id } = await group();
    const times = (await groupTimes(f.org.slug, id))!;
    const { starts } = await getStartTimes(times.et, start, new Date(start.getTime() + HOUR), times.moved);
    // Die bisherige Zeit steht nicht zur Wahl, überschneiden darf sich die neue mit ihr aber
    expect(starts).toEqual([15, 30, 45].map((min) => start.getTime() / MIN + min));
    expect((await getStartTimes(et, start, new Date(start.getTime() + HOUR))).seats).toEqual([1, 4, 4]);
    auth.auth.mockResolvedValue({ user: { id: ben.id } });
    expect(await groupTimes(f.org.slug, id)).toBeNull();
    auth.auth.mockResolvedValue(null);
    expect(await groupTimes(f.org.slug, id)).toBeNull();
  });

  it("übergibt nur mit allen Teilnehmern", async () => {
    const { bookings, id } = await group();
    await db.webhook.update({ where: { id: hook }, data: { active: true } });
    expect(await submit(actions.handOverBooking, { id: bookings[1].id, to: ben.id })).toMatchObject({ ok: false, message: "Ein Gruppentermin lässt sich nur mit allen Teilnehmern übergeben." });
    expect(await submit(actions.handOverBooking, { id, to: ben.id, note: "Matten sind im Schrank" })).toBe("/dashboard/bookings?uebergeben=1");
    const now = await stored(id);
    expect(now.map((b) => [b.hostId, b.coHostIds, b.manageToken])).toEqual(bookings.map((b) => [ben.id, [], b.manageToken]));
    expect([...calendar.values()]).toEqual([expect.objectContaining({ userId: ben.id, summary: "Yoga (3 von 4)" })]);
    expect(new Set(now.map((b) => b.googleEventId))).toEqual(new Set(calendar.keys()));
    expect(mailTo("lea@example.com")).toContain("Ben übernimmt ihn für Anna");
    expect(mailTo("lea@example.com")).not.toMatch(/Kim|Matten/);
    expect(mailTo(ben.email)).toContain("Matten sind im Schrank");
    expect(mailTo(ben.email)).toContain("Plätze: 3 von 4 belegt");
    expect(inbox()).toHaveLength(4);
    expect(await hooks()).toEqual(["booking.reassigned", "booking.reassigned"]);
  });

  it("lässt Mitglieder nur an die eigenen Gruppen", async () => {
    const { id } = await group();
    as(ben, "MEMBER");
    expect(await submit(actions.cancelBookingFromDashboard, { id })).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    expect(await submit(actions.moveBookingFromDashboard, { id, start: other.toISOString() })).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    expect(await submit(actions.markNoShow, { id, missed: "1" })).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    as(anna, "OWNER");
    session.requireMember.mockResolvedValue({ org: { ...f.org, id: "fremd" }, user: anna, membership: { role: "OWNER" } });
    expect(await submit(actions.cancelBookingFromDashboard, { id })).toMatchObject({ ok: false, message: "Diesen Termin gibt es nicht mehr." });
  });

  it("übernimmt eine neue Zeit aus dem Kalender für alle und fragt nach einer Löschung nur einmal", async () => {
    const { id } = await group();
    const [eventId] = calendar.keys();
    Object.assign(calendar.get(eventId)!, { start: other, end: new Date(other.getTime() + HOUR), changedAt: new Date() });
    await syncCalendars(later(3 * HOUR));
    expect(google.findGoogleEvent).toHaveBeenCalledTimes(1);
    expect((await stored(id)).map((b) => [b.startTime, b.endTime])).toEqual([1, 2].map(() => [other, new Date(other.getTime() + HOUR)]));
    expect(inbox()).toHaveLength(4);
    expect(mailTo(anna.email)).toContain("der Gruppentermin „Yoga“ wurde im Kalender verschoben");

    mail.sendMail.mockClear();
    calendar.clear();
    await syncCalendars(later(6 * HOUR));
    expect(await askAboutGone(later(6 * HOUR + 10 * MIN))).toBe(1);
    expect((await stored(id)).every((b) => b.calendarGoneAt)).toBe(true);
    expect(inbox()).toEqual([expect.stringContaining(anna.email!)]);
    expect(mailTo(anna.email)).toContain("der Gruppentermin „Yoga“ steht nicht mehr in deinem Kalender");

    // Wieder eintragen gilt für alle, Kunden haben davon nichts gemerkt
    mail.sendMail.mockClear();
    await submit(actions.restoreBooking, { id });
    expect([...calendar.values()]).toEqual([expect.objectContaining({ start: other, summary: "Yoga (3 von 4)" })]);
    expect((await stored(id)).map((b) => [b.calendarGoneAt, b.googleEventId])).toEqual([1, 2].map(() => [null, [...calendar.keys()][0]]));
    expect(inbox()).toEqual([]);
  });

  it("erinnert jeden Kunden und den Gastgeber nur einmal", async () => {
    const { id } = await group();
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [1440] } });
    await db.booking.updateMany({ where: { groupId: id }, data: { createdAt: new Date(Date.now() - HOUR) } });
    const now = new Date(start.getTime() - 24 * HOUR);
    expect(await sendDueReminders({ organizationId: f.org.id, now })).toBe(2);
    expect(inbox().map((line) => line.split(": ")[0])).toEqual(["gast@example.com", anna.email, "kim@example.com", "lea@example.com"].sort());
    expect(mailTo(anna.email)).toContain("Plätze: 3 von 4 belegt");
    expect(mailTo(anna.email)).not.toMatch(/Kim|Lea/);
    expect(await sendDueReminders({ organizationId: f.org.id, now })).toBe(0);
    await db.organization.update({ where: { id: f.org.id }, data: { reminderOffsetsMin: [] } });
  });

  it("schließt offene Umbuchungen, wenn die Gruppe abgesagt wird", async () => {
    // Zugesagt werden muss erst, seit der Meeting-Typ umgestellt wurde
    const { et, bookings, id } = await group();
    await db.eventType.update({ where: { id: et.id }, data: { seats: 1, requiresConfirmation: true } });
    const request = await rescheduleBooking(bookings[1].manageToken, other);
    expect(request.status).toBe("PENDING");
    expect(await submit(actions.handOverBooking, { id, to: ben.id })).toMatchObject({ ok: false, message: expect.stringContaining("Beantworte zuerst die Anfrage") });
    await submit(actions.cancelBookingFromDashboard, { id });
    expect((await db.booking.findUniqueOrThrow({ where: { id: request.id } })).status).toBe("DECLINED");
  });

  it("zeigt einen Gruppentermin in Listen als eine Zeile", async () => {
    const { et, bookings, id } = await group();
    const single = await book(await course({ seats: 1, title: "Beratung" }), "Nora", { start: other });
    const second = await book(et, "Olaf", { start: inDays(6, "10:00") });
    await cancelBooking(bookings[1].manageToken);
    const where = { organizationId: f.org.id };
    const rows = async (limit: number) => (await appointments(where, { limit })).map((r) => [r.groupId ?? r.id, r.status, r.taken]);
    expect(await rows(10)).toEqual([[id, "CONFIRMED", 2], [single.id, "CONFIRMED", undefined], [second.groupId, "CONFIRMED", 1]]);
    expect(await rows(2)).toEqual([[id, "CONFIRMED", 2], [single.id, "CONFIRMED", undefined]]);
    expect(await countAppointments({ ...where, status: "CONFIRMED" })).toBe(3);
    // Sind alle weg, steht er als abgesagt da
    await cancelBooking(bookings[0].manageToken);
    expect((await rows(10))[0]).toEqual([id, "CANCELLED", 0]);
    expect((await appointments(where, { limit: 1, direction: "desc" })).map((r) => r.groupId)).toEqual([second.groupId]);
  });

  it("zählt gelöschte Kunden weiter als belegten Platz", async () => {
    const { bookings, id } = await group();
    await db.attendee.deleteMany({ where: { bookingId: bookings[0].id } });
    expect(await takenByGroup([id, "gibt-es-nicht"])).toEqual(new Map([[id, 2]]));
    expect(await takenByGroup([])).toEqual(new Map());
  });
});
