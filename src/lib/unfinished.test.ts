import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { CreatedEvent, NewEvent } from "./google";

/**
 * Stellt nach, dass die App mitten in einer Buchung abstürzt: Der Kalender bekommt die Anfrage vielleicht noch, aber auf
 * seine Antwort wartet niemand mehr. Danach läuft der Minutentakt der neu gestarteten App.
 */
type Account = { userId: string };
const entries = new Map<string, NewEvent & { owner: string }>();
/** Was beim nächsten Eintrag passiert: „vorher“ und „nachher“ sind Abstürze, bevor und nachdem der Kalender ihn angelegt hat */
let next: "gut" | "vorher" | "nachher" | "gestört" = "gut";
const never = () => new Promise<never>(() => {});
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(), updateGoogleEvent: vi.fn(async () => true), cancelGoogleEvent: vi.fn() }));
google.createGoogleEvent.mockImplementation(async ({ userId }: Account, _calendar: string, event: NewEvent): Promise<CreatedEvent> => {
  const now = next;
  if (now === "vorher") return never();
  if (now === "gestört") throw Object.assign(new Error("backendError"), { status: 503 });
  // Wie bei Google: Unter derselben Kennung gibt es nie einen zweiten Eintrag
  if (!entries.has(event.requestId)) entries.set(event.requestId, { ...event, owner: userId });
  return now === "nachher" ? never() : { eventId: event.requestId, uid: `uid-${event.requestId}`, meetUrl: "https://meet.example/abc" };
});
google.cancelGoogleEvent.mockImplementation(async (_account: Account, _calendar: string, id: string) => void entries.delete(id));
vi.mock("@/lib/google", () => google);
const zoom = vi.hoisted(() => ({ hasZoom: vi.fn(async () => true), createZoomMeeting: vi.fn(), deleteZoomMeeting: vi.fn(async () => {}) }));
vi.mock("@/lib/zoom", async (orig) => ({ ...(await orig<typeof import("@/lib/zoom")>()), ...zoom }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));

describe.skipIf(!process.env.DATABASE_URL)("Absturz mitten in einer Buchung", async () => {
  const { db } = await import("@/lib/db");
  const { bookOnce, fingerprint } = await import("./bookOnce");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { BOOKING_DETAILS } = await import("./bookingEffects");
  const { putBack } = await import("./calendarSync");
  const { runDueJobs } = await import("./jobs");
  const { confirmRequest, findRequest } = await import("./requests");
  const { enterSeries } = await import("./series");
  const { loadEventTypeById } = await import("./slots");
  const { finishNow } = await import("./unfinished");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;

  beforeAll(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    f = await createFixture("absturz", 2);
  });
  afterEach(async () => {
    next = "gut";
    entries.clear();
    vi.clearAllMocks();
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await f.remove();
  });

  const type = async (data = {}) => (await loadEventTypeById((await f.eventType(data)).id))!;
  const kim = (start: Date) => ({ name: "Kim Muster", email: "kim@example.com", timeZone: "UTC", guests: [], start });
  const bookings = () => db.booking.findMany({ where: { organizationId: f.org.id }, include: BOOKING_DETAILS, orderBy: { createdAt: "asc" } });
  const jobs = () => db.job.findMany({ where: { organizationId: f.org.id } });
  const told = () => mail.sendMail.mock.calls.map(([to, subject]) => `${to.startsWith("host") ? "Gastgeber" : to}: ${subject.split(":")[0]}`).sort();

  /** Die App stürzt ab, während sie auf den Kalender wartet: Der Vorgang endet nie, und niemand hat etwas erfahren */
  async function crash(moment: "vorher" | "nachher", work: () => Promise<unknown>, times = 1) {
    const before = google.createGoogleEvent.mock.calls.length;
    next = moment;
    void work().catch(() => {});
    await vi.waitFor(() => expect(google.createGoogleEvent.mock.calls.length).toBe(before + times), { timeout: 5000 });
    next = "gut";
    mail.sendMail.mockClear();
  }
  /** Minuten später läuft die App wieder */
  async function later() {
    await db.job.updateMany({ where: { organizationId: f.org.id }, data: { runAt: new Date(Date.now() - 1000) } });
    await runDueJobs(f.org.id);
  }

  it.each(["vorher", "nachher"] as const)("bringt die Buchung danach zu Ende, wenn es kurz %s passiert", async (moment) => {
    const et = await type();
    await crash(moment, () => createBooking(et, kim(inDays(3, "09:00"))));
    const [lost] = await bookings();
    expect(lost).toMatchObject({ status: "CONFIRMED", googleEventId: null });
    // Solange der Vorgang noch laufen könnte, mischt sich niemand ein
    await runDueJobs(f.org.id);
    expect((await bookings())[0].googleEventId).toBeNull();

    await later();
    const [booking] = await bookings();
    expect(entries.size).toBe(1);
    expect(entries.get(booking.googleEventId!)).toMatchObject({ start: booking.startTime });
    expect(booking.meetingUrl).toBe("https://meet.example/abc");
    expect(told()).toEqual(["Gastgeber: Neue Buchung", "kim@example.com: Bestätigt"]);
    expect(await jobs()).toEqual([]);
  });

  it("verschiebt zu Ende und räumt den alten Eintrag weg", async () => {
    const et = await type();
    const old = await createBooking(et, kim(inDays(3, "10:00")));
    await crash("nachher", () => rescheduleBooking(old.manageToken, inDays(4, "10:00")));
    // Der alte Eintrag und der neue, von dem noch niemand weiß
    expect(entries.size).toBe(2);
    await later();
    await later();
    const all = await bookings();
    expect(all.map((b) => b.status)).toEqual(["CANCELLED", "CONFIRMED"]);
    expect([...entries.keys()]).toEqual([all[1].googleEventId]);
    expect(told()).toEqual(["Gastgeber: Verschoben", "kim@example.com: Verschoben"]);
  });

  it("liefert dem Kunden den Termin, wenn sein Browser es noch einmal versucht", async () => {
    const et = await type();
    const request = kim(inDays(3, "11:00"));
    await crash("nachher", () => createBooking(et, request, { requestKey: fingerprint("formular-1", request) }));
    const book = vi.fn((requestKey?: string) => createBooking(et, request, { requestKey }));
    const booking = await bookOnce("formular-1", request, book);
    // Er muss nicht warten, bis der Minutentakt dran ist
    expect(book).not.toHaveBeenCalled();
    expect(booking).toMatchObject({ status: "CONFIRMED", googleEventId: [...entries.keys()][0] });
    expect(await bookings()).toHaveLength(1);

    // Mit einer anderen Kennung ist es ein anderer Kunde, und die Zeit ist vergeben
    await expect(bookOnce("formular-2", request, book)).rejects.toMatchObject({ status: 409 });
  });

  it("schafft es auch, wenn die App beim zweiten Versuch gleich wieder abstürzt", async () => {
    const et = await type();
    const request = kim(inDays(3, "11:00"));
    const requestKey = fingerprint("formular-1", request);
    await crash("nachher", () => createBooking(et, request, { requestKey }));
    const [lost] = await bookings();
    // Einmal beim Kunden, einmal im Minutentakt. Dessen Frist läuft noch minutenlang, obwohl niemand mehr daran arbeitet.
    await crash("vorher", () => finishNow(lost));
    await crash("nachher", later);
    expect(await jobs()).toMatchObject([{ kind: "finish", attempts: 1 }]);
    const booking = await bookOnce("formular-1", request, () => Promise.reject(new Error("bucht ein zweites Mal")));
    expect([...entries.keys()]).toEqual([booking.googleEventId]);
    expect(told()).toEqual(["Gastgeber: Neue Buchung", "kim@example.com: Bestätigt"]);
    expect(await jobs()).toEqual([]);
  });

  it("sagt dem wartenden Kunden ehrlich, wenn es nicht klappt, und lässt nichts stehen", async () => {
    const et = await type({ locationType: "ZOOM" });
    const request = kim(inDays(3, "11:00"));
    zoom.createZoomMeeting.mockResolvedValue({ meetingId: "z3", joinUrl: "https://zoom.example/z3" });
    await crash("nachher", () => createBooking(et, request, { requestKey: fingerprint("formular-1", request) }));
    // Vom Zoom-Meeting weiß die App nach dem Neustart nichts, der zweite Versuch legt eins an
    await db.job.updateMany({ where: { organizationId: f.org.id }, data: { payload: { ...((await jobs())[0].payload as object), zoom: undefined } } });
    next = "gestört";
    const book = (requestKey?: string) => createBooking(et, request, { requestKey });
    await expect(bookOnce("formular-1", request, book)).rejects.toMatchObject({ status: 502 });
    // Die Zeit ist gleich wieder frei, der Eintrag vom ersten Mal verschwindet und das Zoom-Meeting auch
    expect(await bookings()).toEqual([]);
    await later();
    expect(entries.size).toBe(0);
    expect(zoom.deleteZoomMeeting.mock.calls).toEqual([[f.hosts[0].id, "z3"]]);
    expect(told()).toEqual([]);
    expect(await jobs()).toEqual([]);

    next = "gut";
    expect((await bookOnce("formular-1", request, book)).status).toBe("CONFIRMED");
    expect(entries.size).toBe(1);
  });

  it("bucht nur einmal, wenn Kunde und Minutentakt es gleichzeitig versuchen", async () => {
    const et = await type();
    for (const [hour, trouble] of [["11:00", false], ["13:00", true]] as const) {
      const request = kim(inDays(3, hour));
      await crash("nachher", () => createBooking(et, request, { requestKey: fingerprint(hour, request) }));
      // Beim zweiten Mal klappt es nur bei einem von beiden: Der Kunde bekommt einen Fehler, also darf nichts übrig bleiben
      if (trouble) google.createGoogleEvent.mockRejectedValueOnce(Object.assign(new Error("backendError"), { status: 503 }));
      const customer = bookOnce(hour, request, () => Promise.reject(new Error("bucht ein zweites Mal")));
      const [answer] = await Promise.allSettled([customer, later()]);
      await later();
      const mine = (await bookings()).filter((b) => b.startTime.getTime() === request.start.getTime());
      expect(mine).toHaveLength(answer.status === "fulfilled" ? 1 : 0);
      expect([...entries.values()].filter((e) => e.start.getTime() === request.start.getTime()).map((e) => e.requestId)).toEqual(mine.map((b) => b.googleEventId));
      expect(told()).toEqual(mine.length ? ["Gastgeber: Neue Buchung", "kim@example.com: Bestätigt"] : []);
      expect(await jobs()).toEqual([]);
    }
  });

  it("sagt dem Kunden zu, wenn sein Versuch scheitert, aber der Minutentakt gerade schneller war", async () => {
    const et = await type();
    const request = kim(inDays(3, "15:00"));
    // Der Reihe nach: Dieser Anlauf wartet auf den Kalender, ein anderer wird fertig, dann erst kommt der Fehler
    const overtaken = async (work: () => Promise<unknown>) => {
      const before = google.createGoogleEvent.mock.calls.length;
      let fail = () => {};
      google.createGoogleEvent.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(Object.assign(new Error("backendError"), { status: 503 })))));
      const answer = work();
      await vi.waitFor(() => expect(google.createGoogleEvent.mock.calls.length).toBe(before + 1), { timeout: 5000 });
      await later();
      fail();
      return answer;
    };
    await crash("nachher", () => createBooking(et, request, { requestKey: fingerprint("a", request) }));
    const again = await overtaken(() => bookOnce("a", request, () => Promise.reject(new Error("bucht ein zweites Mal"))));
    const other = kim(inDays(3, "16:00"));
    const first = await overtaken(() => createBooking(et, other));
    const all = await bookings();
    expect(all.map((b) => [b.status, b.googleEventId])).toEqual([again, first].map((b) => ["CONFIRMED", (b as { googleEventId: string }).googleEventId]));
    expect([...entries.keys()]).toEqual(all.map((b) => b.googleEventId));
    expect(told()).toEqual(["Gastgeber: Neue Buchung", "Gastgeber: Neue Buchung", "kim@example.com: Bestätigt", "kim@example.com: Bestätigt"]);
    expect(await jobs()).toEqual([]);
  });

  it("nimmt die Buchung zurück, wenn der Kalender auf Dauer nicht antwortet", async () => {
    const et = await type({ locationType: "ZOOM" });
    zoom.createZoomMeeting.mockResolvedValue({ meetingId: "z1", joinUrl: "https://zoom.example/z1" });
    const old = await createBooking(et, kim(inDays(3, "12:00")));
    zoom.createZoomMeeting.mockResolvedValue({ meetingId: "z2", joinUrl: "https://zoom.example/z2" });
    await crash("nachher", () => rescheduleBooking(old.manageToken, inDays(4, "12:00")));
    next = "gestört";
    for (let i = 0; i < 3; i++) await later();
    expect((await bookings()).map((b) => b.status)).toEqual(["CANCELLED", "CONFIRMED"]);
    // Jeder Anlauf nimmt dasselbe Meeting, sonst stünde im Kalender ein anderer Link als in der Mail
    expect(zoom.createZoomMeeting).toHaveBeenCalledTimes(2);
    expect(google.createGoogleEvent.mock.lastCall![2]).toMatchObject({ location: "https://zoom.example/z2", resumed: true });

    await later();
    await later();
    // Alles ist wieder wie vor dem Verschieben, und niemand hat eine Mail bekommen
    const all = await bookings();
    expect(all.map((b) => ({ id: b.id, status: b.status }))).toEqual([{ id: old.id, status: "CONFIRMED" }]);
    expect([...entries.keys()]).toEqual([old.googleEventId]);
    expect(zoom.deleteZoomMeeting.mock.calls).toEqual([[f.hosts[0].id, "z2"]]);
    expect(told()).toEqual([]);
    expect(await jobs()).toEqual([]);
  });

  it("räumt nur auf, wenn der Termin inzwischen abgesagt ist", async () => {
    const et = await type();
    await crash("nachher", () => createBooking(et, kim(inDays(3, "13:00"))));
    const [{ manageToken }] = await bookings();
    await cancelBooking(manageToken);
    await later();
    await later();
    expect(entries.size).toBe(0);
    expect(google.createGoogleEvent).toHaveBeenCalledTimes(1);
    expect(await jobs()).toEqual([]);
  });

  it("macht auch eine Zusage fertig", async () => {
    const et = await type({ requiresConfirmation: true });
    const request = await createBooking(et, kim(inDays(3, "14:00")));
    const by = { userId: f.hosts[0].id, name: "Gastgeber 1" };
    await crash("vorher", () => confirmRequest(request, by));
    await later();
    await later();
    expect(await findRequest({ id: request.id })).toMatchObject({ status: "CONFIRMED", googleEventId: [...entries.keys()][0] });
    expect(told()).toContain("kim@example.com: Bestätigt");

    // Geht es gar nicht, ist die Anfrage wieder offen, und der Gastgeber kann es noch einmal versuchen
    const second = await createBooking(et, kim(inDays(4, "14:00")));
    await crash("vorher", () => confirmRequest(second, by));
    next = "gestört";
    for (let i = 0; i < 4; i++) await later();
    expect(await findRequest({ id: second.id })).toMatchObject({ status: "PENDING", googleEventId: null });
  });

  it("trägt einen gelöschten Eintrag zu Ende ein oder fragt den Gastgeber wieder", async () => {
    const et = await type();
    const { id } = await createBooking(et, kim(inDays(3, "15:00")));
    const gone = async () => {
      entries.clear();
      await db.booking.update({ where: { id }, data: { calendarGoneAt: new Date(), calendarGoneMailedAt: new Date() } });
      return db.booking.findUniqueOrThrow({ where: { id }, include: BOOKING_DETAILS });
    };
    await crash("vorher", async () => putBack(await gone()));
    await later();
    expect((await bookings())[0]).toMatchObject({ calendarGoneAt: null, googleEventId: [...entries.keys()][0] });

    const before = await gone();
    await crash("vorher", () => putBack(before));
    next = "gestört";
    for (let i = 0; i < 4; i++) await later();
    expect((await bookings())[0]).toMatchObject({ googleEventId: before.googleEventId, calendarGoneAt: before.calendarGoneAt, calendarGoneMailedAt: before.calendarGoneMailedAt });
  });

  it("vergisst bei einem Gruppentermin niemanden, der inzwischen dazugekommen ist", async () => {
    const et = await type({ seats: 5 });
    await crash("vorher", () => createBooking(et, kim(inDays(3, "16:00"))));
    // Eine Minute später gilt der Versuch als abgebrochen, und andere können buchen
    await db.booking.updateMany({ where: { organizationId: f.org.id }, data: { calendarBusyUntil: new Date(Date.now() - 1000) } });
    await createBooking(et, { ...kim(inDays(3, "16:00")), name: "Lea", email: "lea@example.com" });
    next = "gestört";
    for (let i = 0; i < 5; i++) await later();
    // Lea hat schon eine Zusage, deshalb bleibt es bei weiteren Versuchen
    expect((await bookings()).map((b) => b.status)).toEqual(["CONFIRMED", "CONFIRMED"]);
    next = "gut";
    await later();
    const all = await bookings();
    expect(new Set(all.map((b) => b.googleEventId))).toEqual(new Set(entries.keys()));
    expect([...entries.values()][0].summary).toBe("Beratung (2 von 5)");
  });

  it("schickt die Mail zu einer Serie auch dann, wenn die App beim Eintragen abstürzt", async () => {
    const et = await type();
    const by = { userId: f.hosts[0].id, name: "Gastgeber 1" };
    const enter = (start: Date, seriesId: string) => createBooking(et, kim(start), { approved: true, enteredBy: by, seriesId });
    await crash("nachher", () => enterSeries(f.org.id, [inDays(5, "09:00"), inDays(12, "09:00")], by, enter), 2);
    await later();
    await later();
    expect((await bookings()).map((b) => b.googleEventId).sort()).toEqual([...entries.keys()].sort());
    expect(mail.sendMail.mock.calls.filter(([to]) => to === "kim@example.com")).toHaveLength(1);
    expect(await jobs()).toEqual([]);

    // Läuft alles glatt, gibt es davon nichts
    mail.sendMail.mockClear();
    await enterSeries(f.org.id, [inDays(5, "11:30"), inDays(12, "11:30")], by, enter);
    expect(mail.sendMail.mock.calls.filter(([to]) => to === "kim@example.com")).toHaveLength(1);
    expect(await jobs()).toEqual([]);
  });
});
