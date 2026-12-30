import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
type Entry = { summary: string; attendees: { email: string }[]; description: string; withMeet: boolean };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn(), updateGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: unknown[]) => true) }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));

describe.skipIf(!hasDb)("Gruppentermine buchen", async () => {
  const { db } = await import("@/lib/db");
  const { bookedResult } = await import("./bookedResult");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { getOffers, getStartTimes, loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  const start = inDays(4, "10:00");
  const end = new Date(start.getTime() + 30 * 60_000);
  /** Was im Kalender steht: Eintrag und Titel */
  const calendar = new Map<string, string>();

  const course = async (data: Parameters<typeof f.eventType>[0] = {}) => (await loadEventTypeById((await f.eventType({ title: "Yoga", seats: 3, ...data })).id))!;
  type Type = Awaited<ReturnType<typeof course>>;
  const book = (et: Type, who: string, more: { start?: Date; guests?: string[] } = {}) =>
    createBooking(et, { name: who, email: `${who.toLowerCase()}@example.com`, timeZone: "UTC", guests: [], start, ...more });
  /** Belegte Plätze, die Kunden sehen. Ohne freie Plätze fehlt die Zeit. */
  const seatsAt = async (et: Type, at = start) => (await getOffers(et, at, new Date(at.getTime() + 30 * 60_000))).find((o) => o.start.getTime() === at.getTime())?.seats;
  const mailsTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address).map(([, subject, text, html, more]) => ({ subject, text, html, ...(more as { calendarFile?: string; replyTo?: string }) }) as { subject: string; text: string; html: string; calendarFile?: string; replyTo?: string });
  const status = async (id: string) => (await db.booking.findUniqueOrThrow({ where: { id } })).status;

  beforeAll(async () => {
    f = await createFixture("gruppe", 3);
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendar.clear();
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockResolvedValue([]);
    google.createGoogleEvent.mockImplementation(async (_account, _calendar, { summary, withMeet }: Entry) => {
      const eventId = `evt-${++n}`;
      calendar.set(eventId, summary);
      return { eventId, uid: `uid-${n}`, meetUrl: withMeet ? `https://meet.example/${n}` : null };
    });
    google.updateGoogleEvent.mockImplementation(async (_account, _calendar, eventId: string, { summary }: { summary: string }) => {
      if (!calendar.has(eventId)) return false;
      calendar.set(eventId, summary);
      return true;
    });
    google.cancelGoogleEvent.mockImplementation(async (_account, _calendar, eventId: string) => void calendar.delete(eventId));
  });

  it("legt für den ersten Kunden einen Termin an, alle weiteren kommen dazu", async () => {
    const et = await course();
    const first = await book(et, "Anna");
    expect(await seatsAt(et)).toBe(2);
    const second = await book(et, "Bernd");

    expect(google.createGoogleEvent).toHaveBeenCalledTimes(1);
    expect([...calendar.values()]).toEqual(["Yoga (2 von 3)"]);
    expect(second).toMatchObject({ groupId: first.groupId, googleEventId: first.googleEventId, meetingUrl: first.meetingUrl, hostId: first.hostId });
    expect(first.groupId).toMatch(/^[0-9a-f]{24}$/);
    expect(second.manageToken).not.toBe(first.manageToken);
    // Der Gastgeber erfährt bei jeder Buchung, wie voll es ist
    expect(mailsTo(f.hosts[0].email).map((m) => /Plätze: .*/.exec(m.text)?.[0])).toEqual(["Plätze: 1 von 3 belegt", "Plätze: 2 von 3 belegt"]);
  });

  it("kündigt nur dann eine E-Mail an, wenn auch eine kommt", async () => {
    const booking = await book(await course(), "Anna");
    expect(bookedResult(booking).group).toEqual({ mailed: false });
    vi.stubEnv("SMTP_HOST", "mail.example.com");
    expect(bookedResult(booking).group).toEqual({ mailed: true });
    vi.unstubAllEnvs();
    expect(bookedResult(await book(await course({ seats: 1 }), "Bernd", { start: inDays(5, "10:00") })).group).toBeUndefined();
  });

  it("verrät Kunden nichts voneinander", async () => {
    const et = await course();
    await book(et, "Anna", { guests: ["gast@example.com"] });
    await book(et, "Bernd");
    const [[, , entry]] = google.createGoogleEvent.mock.calls as [[unknown, unknown, Entry]];
    expect(entry.attendees).toEqual([]);
    expect(entry.summary + entry.description).not.toMatch(/Anna|gast@/);
    const [toBernd] = mailsTo("bernd@example.com");
    expect(toBernd.text + toBernd.html + toBernd.calendarFile).not.toMatch(/Anna|anna@|gast@/i);
    expect(toBernd.replyTo).toBe(f.hosts[0].email);
    // Statt einer Einladung liegt der Termin als Datei bei, mit eigener Kennung und bei Gästen ohne den Link zum Absagen
    const uid = (file?: string) => /^UID:(.*)$/m.exec(file ?? "")?.[1].trim();
    const [toAnna, toGuest] = [mailsTo("anna@example.com")[0], mailsTo("gast@example.com")[0]];
    expect(uid(toAnna.calendarFile)).toBeTruthy();
    expect(uid(toAnna.calendarFile)).not.toBe(uid(toBernd.calendarFile));
    const { manageToken } = await db.booking.findFirstOrThrow({ where: { organizationId: f.org.id, attendees: { some: { name: "Anna" } } } });
    expect(toAnna.calendarFile?.replaceAll("\r\n ", "")).toContain(manageToken);
    expect((toGuest.text + toGuest.html + toGuest.calendarFile).replaceAll("\r\n ", "")).not.toContain(manageToken);
  });

  it("zählt Gäste als eigene Plätze und erklärt, wenn es zu wenige sind", async () => {
    const et = await course();
    await book(et, "Anna", { guests: ["gast@example.com"] });
    await expect(book(et, "Bernd", { guests: ["b2@example.com"] })).rejects.toThrow("So viele Plätze sind zu dieser Zeit nicht mehr frei");
    await expect(book(et, "Carla", { start: inDays(5, "10:00"), guests: ["c1@example.com", "c2@example.com", "c3@example.com"] })).rejects.toThrow("So viele Plätze");
    await book(et, "Bernd");
    expect(await seatsAt(et)).toBeUndefined();
    await expect(book(et, "Dora")).rejects.toThrow("nicht mehr frei");
    expect(await db.booking.count({ where: { eventTypeId: et.id } })).toBe(2);
  });

  it("vergibt bei gleichzeitigen Buchungen jeden Platz nur einmal", async () => {
    const et = await course();
    const results = await Promise.allSettled(["Anna", "Bernd", "Carla", "Dora", "Emil", "Fritz"].map((who) => book(et, who)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const bookings = await db.booking.findMany({ where: { eventTypeId: et.id } });
    expect(bookings).toHaveLength(3);
    expect(new Set(bookings.map((b) => b.groupId)).size).toBe(1);
    expect(new Set(bookings.map((b) => b.googleEventId)).size).toBe(1);
    expect([...calendar.values()]).toEqual(["Yoga (3 von 3)"]);
  });

  it("lässt den Termin für die anderen bestehen, wenn einer absagt, und löscht ihn mit dem letzten", async () => {
    const et = await course();
    const [anna, bernd] = [await book(et, "Anna"), await book(et, "Bernd")];
    vi.clearAllMocks();
    await cancelBooking(anna.manageToken);
    expect([...calendar.values()]).toEqual(["Yoga (1 von 3)"]);
    expect(await status(bernd.id)).toBe("CONFIRMED");
    expect(await seatsAt(et)).toBe(2);
    expect(mailsTo("bernd@example.com")).toEqual([]);
    expect(mailsTo(f.hosts[0].email)[0].text).toContain("Der Termin findet weiter statt.");

    await cancelBooking(bernd.manageToken);
    expect(calendar.size).toBe(0);
    expect(mailsTo(f.hosts[0].email)[1].text).toContain("Damit kommt niemand mehr");
    // Danach beginnt eine neue Gruppe
    expect((await book(et, "Carla")).groupId).not.toBe(anna.groupId);
    expect(await seatsAt(et)).toBe(2);
  });

  it("belegt die Zeit des Gastgebers für alles andere", async () => {
    const et = await course();
    await book(et, "Anna");
    const single = await course({ seats: 1, title: "Beratung" });
    expect(await seatsAt(single)).toBeUndefined();
    // Eine einzelne Buchung wird nie zur Gruppe, auch wenn der Meeting-Typ später mehrere Plätze bekommt
    const later = inDays(4, "12:00");
    await book(single, "Bernd", { start: later });
    await db.eventType.update({ where: { id: single.id }, data: { seats: 5 } });
    const grown = (await loadEventTypeById(single.id))!;
    expect(await seatsAt(grown, later)).toBeUndefined();
    await expect(book(grown, "Carla", { start: later })).rejects.toThrow("nicht mehr frei");
  });

  it("zeigt freie Plätze nur auf Wunsch", async () => {
    const et = await course();
    await book(et, "Anna");
    const range = [start, end] as const;
    const at = async (type: Type) => {
      const { starts, seats } = await getStartTimes(type, ...range);
      return { offered: starts.includes(start.getTime() / 60_000), seats: seats?.[starts.indexOf(start.getTime() / 60_000)] };
    };
    expect(await at(et)).toEqual({ offered: true, seats: 2 });
    expect(await at({ ...et, showSeats: false })).toEqual({ offered: true, seats: undefined });
  });

  it("zählt für Limits den Termin und nicht die Teilnehmer", async () => {
    const et = await course({ maxPerDay: 1 });
    await book(et, "Anna");
    // Dazukommen geht weiter, ein zweiter Kurs am selben Tag nicht
    await book(et, "Bernd");
    expect(await seatsAt(et)).toBe(1);
    expect(await seatsAt(et, inDays(4, "14:00"))).toBeUndefined();
    await expect(book(et, "Carla", { start: inDays(4, "14:00") })).rejects.toThrow("nicht mehr frei");
    expect(await seatsAt(et, inDays(5, "14:00"))).toBe(3);
  });

  it("bucht einen Kunden von einem Kurs in den anderen um", async () => {
    const et = await course();
    const other = inDays(5, "10:00");
    const [anna, bernd] = [await book(et, "Anna"), await book(et, "Bernd")];
    const carla = await book(et, "Carla", { start: other });
    expect([...calendar.values()]).toEqual(["Yoga (2 von 3)", "Yoga (1 von 3)"]);

    const moved = await rescheduleBooking(anna.manageToken, other);
    expect(moved.groupId).toBe(carla.groupId);
    expect(await status(anna.id)).toBe("CANCELLED");
    expect([...calendar.values()]).toEqual(["Yoga (1 von 3)", "Yoga (2 von 3)"]);
    // Der letzte nimmt den alten Termin mit
    await rescheduleBooking(bernd.manageToken, other);
    expect([...calendar.values()]).toEqual(["Yoga (3 von 3)"]);
    expect(await seatsAt(et, other)).toBeUndefined();
    expect(await seatsAt(et)).toBe(3);
  });

  it("gibt bei einem Ansturm genau die freien Plätze her, auch wenn der Kalender langsam ist", async () => {
    const et = await course({ seats: 20 });
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // Wie bei Google: Was jemand anderes gerade eingetragen hat, zählt sofort als belegt. Jede zweite Abfrage dauert länger,
    // in der Zwischenzeit eröffnet ein anderer Kunde den Kurs.
    let asked = 0;
    google.getGoogleBusy.mockImplementation(async () => {
      await pause(asked++ % 2 ? 120 : 20);
      return calendar.size ? [{ start, end }] : [];
    });
    google.createGoogleEvent.mockImplementation(async (_account, _calendar, { summary }: Entry) => {
      calendar.set("kurs", summary);
      await pause(150);
      return { eventId: "kurs", uid: "kurs", meetUrl: null };
    });
    const results = await Promise.allSettled(Array.from({ length: 24 }, (_, i) => book(et, `Kunde${i}`)));
    const failed = results.flatMap((r) => (r.status === "rejected" ? [(r.reason as Error).message] : []));
    expect(failed).toHaveLength(4);
    for (const message of failed) expect(message).toMatch(/nicht mehr frei|gerade vergeben/);
    expect(google.createGoogleEvent).toHaveBeenCalledTimes(1);
    expect([...calendar.values()]).toEqual(["Yoga (20 von 20)"]);
    // Die Anzahl wird nicht für jeden Kunden einzeln geschrieben
    expect(google.updateGoogleEvent.mock.calls.length).toBeLessThan(20);
    expect(await db.job.count({ where: { organizationId: f.org.id } })).toBe(0);
  });

  it("nimmt die Buchung zurück, wenn der Kalender den Termin nicht annimmt", async () => {
    const et = await course();
    google.createGoogleEvent.mockRejectedValue(new Error("Google ist weg"));
    await expect(book(et, "Anna")).rejects.toThrow("konnte nicht im Kalender eingetragen werden");
    expect(await db.booking.count({ where: { eventTypeId: et.id } })).toBe(0);
    expect(await seatsAt(et)).toBe(3);
  });

  it("kommt auch zu einem Termin dazu, den gerade jemand anderes hält", async () => {
    const et = await course();
    const first = await book(et, "Anna");
    const [, ben] = f.hosts;
    await db.booking.updateMany({ where: { groupId: first.groupId }, data: { hostId: ben.id } });
    // Der eigentliche Gastgeber wäre frei, einen zweiten Kurs gibt es deshalb trotzdem nicht
    expect(await seatsAt(et)).toBe(2);
    expect(await book(et, "Bernd")).toMatchObject({ groupId: first.groupId, hostId: ben.id });
    await book(et, "Carla");
    expect(await seatsAt(et)).toBeUndefined();
    await expect(book(et, "Dora")).rejects.toThrow("nicht mehr frei");
  });

  it("füllt reihum zuerst den angefangenen Kurs und eröffnet dann den nächsten", async () => {
    const et = await course({ mode: "ROUND_ROBIN", seats: 2 });
    const bookings = [];
    for (const who of ["Anna", "Bernd", "Carla", "Dora", "Emil", "Fritz"]) bookings.push(await book(et, who));
    const groups = bookings.map((b) => b.groupId);
    expect(new Set(groups).size).toBe(3);
    expect([groups[0], groups[2], groups[4]]).toEqual([groups[1], groups[3], groups[5]]);
    expect(new Set(bookings.map((b) => b.hostId)).size).toBe(3);
    // Jeder Termin zählt in der Reihenfolge einmal, egal wie viele kommen
    const turns = await db.eventTypeHost.findMany({ where: { eventTypeId: et.id }, select: { turn: true } });
    expect(new Set(turns.map((t) => t.turn)).size).toBe(1);
    await expect(book(et, "Gerd")).rejects.toThrow("nicht mehr frei");
  });
});
