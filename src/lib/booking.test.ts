import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerError } from "./texts/errors";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({
  getGoogleBusy: vi.fn(),
  createGoogleEvent: vi.fn(),
  cancelGoogleEvent: vi.fn(),
}));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));

describe.skipIf(!hasDb)("Buchen, absagen, verschieben", async () => {
  const { db } = await import("@/lib/db");
  const { cancelBooking, createBooking, createBookingWithAnswers, rescheduleBooking } = await import("./booking");
  const { runDueJobs } = await import("./jobs");
  const { loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  type Fixture = Awaited<ReturnType<typeof createFixture>>;
  let f: Fixture;

  const load = async (id: string) => (await loadEventTypeById(id))!;
  const customer = { name: "Kundin", email: "kundin@example.com", timeZone: "UTC", guests: [] as string[] };
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address);
  const confirmed = (eventTypeId: string) => db.booking.findMany({ where: { eventTypeId, status: "CONFIRMED" }, orderBy: { startTime: "asc" } });

  beforeAll(async () => {
    f = await createFixture("buchen", 2);
  });
  afterAll(() => f.remove());
  beforeEach(() => {
    mail.sendMail.mockClear();
    google.cancelGoogleEvent.mockReset().mockResolvedValue(undefined);
    google.getGoogleBusy.mockReset().mockResolvedValue([]);
    let n = 0;
    google.createGoogleEvent.mockReset().mockImplementation(async () => ({ eventId: `evt-${++n}`, meetUrl: "https://meet.example/x", uid: `uid-${n}@google.com` }));
  });

  it("schreibt auch den Gastgebern, außer sie möchten das nicht", async () => {
    const et = await load((await f.eventType({ mode: "COLLECTIVE" })).id);
    await createBooking(et, { ...customer, start: inDays(3, "09:00"), notes: "Es geht um den Umbau", guests: ["gast@example.com"] });
    const [, subject, text, html] = mailTo(f.hosts[0].email)[0];
    expect(subject).toContain("Neue Buchung: Beratung mit Kundin");
    expect(text).toContain("kundin@example.com");
    expect(text).toContain("Es geht um den Umbau");
    expect(html).toContain("Es geht um den Umbau");
    expect(mailTo(f.hosts[1].email)).toHaveLength(1);
    // Der Link zum Absagen geht nur an die Kundin, auch nicht über die Beschreibung im Kalender
    expect(mailTo("kundin@example.com")[0][2]).toContain("/booking/");
    expect(mailTo("gast@example.com")[0][2]).not.toContain("/booking/");
    expect(google.createGoogleEvent.mock.calls[0][2].description).not.toContain("/booking/");

    await db.user.update({ where: { id: f.hosts[1].id }, data: { notifyBookings: false } });
    mail.sendMail.mockClear();
    await createBooking(await load(et.id), { ...customer, start: inDays(3, "10:00") });
    expect(mailTo(f.hosts[0].email)).toHaveLength(1);
    expect(mailTo(f.hosts[1].email)).toHaveLength(0);
    await db.user.update({ where: { id: f.hosts[1].id }, data: { notifyBookings: true } });
  });

  it("verschickt über den Kalender keine Links, die jemand ins Formular schreibt", async () => {
    const intake = { enabled: true, mode: "form", questions: [{ id: "web", text: "Webseite?", kind: "text", required: false }] };
    const et = await load((await f.eventType({ intake })).id);
    const booked = await createBookingWithAnswers(et, { ...customer, start: inDays(3, "14:00"), notes: "Gewinnspiel auf https://boese.example/x, jetzt mitmachen" }, { web: "boese.de" });
    const { description } = google.createGoogleEvent.mock.calls[0][2];
    expect(description).toContain("Gewinnspiel auf [Link], jetzt mitmachen");
    expect(description).toContain("Webseite? [Link]");
    expect(description).toContain("sieht zum Schutz vor Missbrauch nur der Gastgeber");
    expect(description).not.toContain("boese");
    // Dem Gastgeber fehlt nichts, und die Kundin bekommt auch sonst nichts davon geschickt
    expect(booked.notes).toContain("https://boese.example/x");
    expect(mailTo(f.hosts[0].email)[0][2]).toContain("https://boese.example/x");
    expect(mailTo("kundin@example.com")[0][2]).not.toContain("boese");
    // Ohne Links steht alles unverändert da
    await createBookingWithAnswers(et, { ...customer, start: inDays(3, "16:00"), notes: "Umbau im 2. OG" }, {});
    expect(google.createGoogleEvent.mock.calls[1][2].description).toMatch(/^Umbau im 2\. OG\n\nVerschieben oder absagen: /);
  });

  it("nimmt die Firma in Kalender und Mail an den Gastgeber auf und behält sie beim Verschieben", async () => {
    const et = await load((await f.eventType({})).id);
    const booked = await createBooking(et, { ...customer, company: "Muster GmbH", start: inDays(20, "09:00") });
    expect(google.createGoogleEvent.mock.calls[0][2].description).toContain("Firma: Muster GmbH");
    expect(google.createGoogleEvent.mock.calls[0][2].summary).toBe(`Beratung: ${f.org.name} und Muster GmbH (Kundin) (DE)`);
    expect(mailTo(f.hosts[0].email)[0][2]).toContain("Firma: Muster GmbH");
    const moved = await rescheduleBooking(booked.manageToken, inDays(20, "11:00"));
    expect(moved.attendees[0].company).toBe("Muster GmbH");
    // Manche Firmen heißen wie ihre Webseite. Buchen können sie trotzdem, nur in der Einladung steht kein Link.
    google.createGoogleEvent.mockClear();
    const domain = await createBooking(et, { ...customer, company: "boese.de", start: inDays(20, "14:00") });
    expect(domain.attendees[0].company).toBe("boese.de");
    expect(google.createGoogleEvent.mock.calls[0][2].description).toContain("Firma: [Link]");
    // Ohne Angabe bleibt das Feld leer
    expect((await createBooking(et, { ...customer, company: "", start: inDays(20, "16:00") })).attendees[0].company).toBeNull();
  });

  it("sagt genau einmal ab, informiert alle und räumt den richtigen Kalender auf", async () => {
    await db.user.update({ where: { id: f.hosts[0].id }, data: { targetCalendarId: "team@group.calendar.google.com" } });
    const et = await load((await f.eventType()).id);
    const booking = await createBooking(et, { ...customer, start: inDays(4, "09:00"), guests: ["gast@example.com"] });
    await db.user.update({ where: { id: f.hosts[0].id }, data: { targetCalendarId: "primary" } });
    mail.sendMail.mockClear();
    await Promise.all([1, 2, 3].map(() => cancelBooking(booking.manageToken, { reason: "Krank geworden" })));

    expect(google.cancelGoogleEvent).toHaveBeenCalledTimes(1);
    expect(google.cancelGoogleEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: f.hosts[0].id }), "team@group.calendar.google.com", booking.googleEventId, false);
    expect(mail.sendMail).toHaveBeenCalledTimes(3);
    expect(mailTo("kundin@example.com")[0][2]).toContain("Sie haben den Termin");
    expect(mailTo("gast@example.com")[0][1]).toContain("Abgesagt: Beratung");
    expect(mailTo(f.hosts[0].email)[0][2]).toContain("Grund: Krank geworden");
    expect(await db.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ status: "CANCELLED", cancelReason: "Krank geworden" });
  });

  it("nennt der Kundin den Grund, wenn der Gastgeber absagt", async () => {
    const et = await load((await f.eventType()).id);
    const booking = await createBooking(et, { ...customer, start: inDays(4, "11:00") });
    mail.sendMail.mockClear();
    await cancelBooking(booking.manageToken, { by: { userId: f.hosts[0].id, name: "Gastgeber 1" }, reason: "Ich bin auf Dienstreise" });
    expect(mailTo("kundin@example.com")[0][2]).toContain("wurde leider abgesagt");
    expect(mailTo("kundin@example.com")[0][2]).toContain("Grund: Ich bin auf Dienstreise");
    expect(mailTo(f.hosts[0].email)).toHaveLength(0); // hat selbst abgesagt
  });

  it("lässt begonnene Termine nicht mehr absagen", async () => {
    const et = await load((await f.eventType()).id);
    const booking = await createBooking(et, { ...customer, start: inDays(4, "12:00") });
    await db.booking.update({ where: { id: booking.id }, data: { startTime: new Date(Date.now() - 60_000) } });
    await expect(cancelBooking(booking.manageToken)).rejects.toThrow("schon begonnen");
  });

  it("holt das Löschen im Kalender nach, wenn er gerade nicht erreichbar ist", async () => {
    const et = await load((await f.eventType()).id);
    const booking = await createBooking(et, { ...customer, start: inDays(4, "13:00") });
    google.cancelGoogleEvent.mockRejectedValueOnce(new Error("Google nicht erreichbar"));
    await cancelBooking(booking.manageToken);
    const [job] = await db.job.findMany({ where: { organizationId: f.org.id } });
    expect(job).toMatchObject({ kind: "calendar", attempts: 1, lastError: "Google nicht erreichbar", failedAt: null });
    await db.job.update({ where: { id: job.id }, data: { runAt: new Date() } });
    await runDueJobs(f.org.id);
    expect(google.cancelGoogleEvent).toHaveBeenCalledTimes(2);
    expect(await db.job.count({ where: { organizationId: f.org.id } })).toBe(0);
  });

  it("hält beim Buchen die Pufferzeiten bestehender Termine ein, auch bei gleichzeitigen Anfragen", async () => {
    const long = await load((await f.eventType({ bufferAfterMin: 30 })).id);
    const short = await load((await f.eventType()).id);
    await createBooking(long, { ...customer, start: inDays(5, "09:00") });
    await expect(createBooking(short, { ...customer, start: inDays(5, "09:30") })).rejects.toBeInstanceOf(CustomerError);
    await expect(createBooking(short, { ...customer, start: inDays(5, "10:00") })).resolves.toBeDefined();
    // Gleichzeitig: beide Zeiten sind frei, zusammen verletzen sie den Puffer
    const results = await Promise.allSettled([
      createBooking(long, { ...customer, start: inDays(5, "12:00") }),
      createBooking(short, { ...customer, start: inDays(5, "12:45") }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("fragt den Kalender auch in den Pufferzeiten ab", async () => {
    const et = await load((await f.eventType({ bufferBeforeMin: 15, bufferAfterMin: 45 })).id);
    await createBooking(et, { ...customer, start: inDays(6, "09:00") });
    const [, , from, to] = google.getGoogleBusy.mock.calls[0];
    expect([from, to]).toEqual([inDays(6, "08:45"), inDays(6, "10:15")]);
  });

  it("verschiebt auch auf eine Zeit, die sich mit der alten überschneidet", async () => {
    const et = await load((await f.eventType({ durationMin: 60 })).id);
    const old = await createBooking(et, { ...customer, start: inDays(7, "09:00") });
    mail.sendMail.mockClear();
    const moved = await rescheduleBooking(old.manageToken, inDays(7, "09:30"));
    // Der Kalender bekommt gesagt, welcher Termin nicht zählt
    expect(google.getGoogleBusy.mock.calls.at(-1)?.[4]).toMatchObject({ eventId: old.googleEventId, uid: old.calendarUid });
    expect((await confirmed(et.id)).map((b) => b.id)).toEqual([moved.id]);
    expect(google.cancelGoogleEvent).toHaveBeenCalledWith(expect.objectContaining({ userId: f.hosts[0].id }), "primary", old.googleEventId, false);
    // Eine Mail pro Person, nicht zusätzlich eine Absage
    expect(mail.sendMail).toHaveBeenCalledTimes(2);
    expect(mailTo("kundin@example.com")[0][2]).toMatch(/Wann: .*09:30[\s\S]*Bisher: .*09:00/);
  });

  it("verschiebt nur einmal, wenn zwei Anfragen gleichzeitig kommen", async () => {
    const et = await load((await f.eventType()).id);
    const old = await createBooking(et, { ...customer, start: inDays(8, "09:00") });
    const results = await Promise.allSettled(["10:00", "11:00", "12:00"].map((time) => rescheduleBooking(old.manageToken, inDays(8, time))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await confirmed(et.id)).toHaveLength(1);
  });

  it("liefert denselben Termin, wenn derselbe Wunsch zum Verschieben noch einmal ankommt", async () => {
    const et = await load((await f.eventType()).id);
    const old = await createBooking(et, { ...customer, start: inDays(8, "14:00") });
    mail.sendMail.mockClear();
    const again = () => rescheduleBooking(old.manageToken, inDays(8, "15:00"));
    const moved = [...(await Promise.all([again(), again()])), await again()];
    expect(new Set(moved.map((b) => b.id)).size).toBe(1);
    expect((await confirmed(et.id)).map((b) => b.id)).toEqual([moved[0].id]);
    expect(mail.sendMail).toHaveBeenCalledTimes(2);
  });

  it("behält den alten Termin, wenn der neue nicht in den Kalender kommt", async () => {
    const et = await load((await f.eventType()).id);
    const old = await createBooking(et, { ...customer, start: inDays(9, "09:00") });
    mail.sendMail.mockClear();
    google.createGoogleEvent.mockRejectedValueOnce(new Error("Kontingent erschöpft"));
    await expect(rescheduleBooking(old.manageToken, inDays(9, "15:00"))).rejects.toMatchObject({ status: 502 });
    expect((await confirmed(et.id)).map((b) => b.id)).toEqual([old.id]);
    expect(await db.booking.count({ where: { eventTypeId: et.id } })).toBe(1);
    expect(mail.sendMail).not.toHaveBeenCalled();
  });

  it("Round Robin: weicht bei gleichzeitigen Buchungen auf die nächste Person aus und verschiebt bei derselben", async () => {
    const et = await load((await f.eventType({ mode: "ROUND_ROBIN" })).id);
    const results = await Promise.allSettled([1, 2, 3].map(() => createBooking(et, { ...customer, start: inDays(10, "09:00") })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const bookings = await confirmed(et.id);
    expect(new Set(bookings.map((b) => b.hostId)).size).toBe(2);

    const second = bookings.find((b) => b.hostId === f.hosts[1].id)!;
    const moved = await rescheduleBooking(second.manageToken, inDays(10, "14:00"));
    expect(moved.hostId).toBe(f.hosts[1].id);
  });

  it("Kollektiv: der Termin blockiert alle beteiligten Gastgeber", async () => {
    const all = await load((await f.eventType({ mode: "COLLECTIVE" })).id);
    const booking = await createBooking(all, { ...customer, start: inDays(11, "09:00") });
    expect([booking.hostId, ...booking.coHostIds].sort()).toEqual(f.hosts.map((h) => h.id).sort());
    const single = await load((await f.eventType({ hosts: { create: { userId: f.hosts[1].id } } })).id);
    await expect(createBooking(single, { ...customer, start: inDays(11, "09:00") })).rejects.toBeInstanceOf(CustomerError);
  });
});
