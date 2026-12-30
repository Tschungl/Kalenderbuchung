import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teamTexts } from "@/lib/texts/team";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const auth = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/auth", () => ({ auth }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const HOUR = 3_600_000;

describe.skipIf(!hasDb)("Anfragen, die ein Gastgeber bestätigt", async () => {
  const { db } = await import("@/lib/db");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { bookedResult } = await import("./bookedResult");
  const { forgetBusy } = await import("./busyCache");
  const { busyHosts, confirmRequest, declineRequest, findRequest, settleRequests } = await import("./requests");
  const { getSlotsForEventType, loadEventTypeById } = await import("./slots");
  const { loadStats } = await import("./stats");
  const { acceptRequest, refuseRequest } = await import("@/app/booking/anfrage/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;

  const load = async (id: string) => (await loadEventTypeById(id))!;
  const type = async (data: Parameters<typeof f.eventType>[0] = {}) => load((await f.eventType({ requiresConfirmation: true, ...data })).id);
  const customer = { name: "Kundin", email: "kundin@example.com", timeZone: "UTC", guests: [] as string[] };
  const stored = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { eventType: true, organization: true, attendees: true, host: true } });
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address);
  const isFree = async (et: Awaited<ReturnType<typeof load>>, start: Date) =>
    (await getSlotsForEventType(et, start, new Date(start.getTime() + HOUR))).some((s) => s.start.getTime() === start.getTime());

  beforeAll(async () => {
    f = await createFixture("anfragen", 3);
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id, status: "PENDING" } });
    mail.sendMail.mockClear();
    auth.mockReset().mockResolvedValue(null);
    google.cancelGoogleEvent.mockReset().mockResolvedValue(undefined);
    google.getGoogleBusy.mockReset().mockResolvedValue([]);
    let n = 0;
    google.createGoogleEvent.mockReset().mockImplementation(async () => ({ eventId: `evt-${++n}`, meetUrl: "https://meet.example/x", uid: `uid-${n}@google.com` }));
  });

  it("reserviert die Zeit, trägt aber noch nichts in Kalender ein", async () => {
    const et = await type();
    const other = await load((await f.eventType()).id);
    await db.user.update({ where: { id: f.hosts[0].id }, data: { notifyBookings: false } });
    const request = await createBooking(et, { ...customer, start: inDays(3, "09:00"), guests: ["gast@example.com"] });
    await db.user.update({ where: { id: f.hosts[0].id }, data: { notifyBookings: true } });

    expect(request.status).toBe("PENDING");
    expect(google.createGoogleEvent).not.toHaveBeenCalled();
    expect(await isFree(other, inDays(3, "09:00"))).toBe(false);
    expect(bookedResult(request)).toMatchObject({ pending: true, keepsOldTime: false, calendarLinks: [], changeable: true });

    // Die Kundin bekommt eine Eingangsbestätigung, der Gast noch nichts, der Gastgeber den Link zum Antworten
    const [, subject, text] = mailTo("kundin@example.com")[0];
    expect(subject).toContain("Anfrage erhalten");
    expect(text).toContain(`/booking/${request.manageToken}`);
    expect(text).not.toContain(request.approvalToken);
    expect(mailTo("gast@example.com")).toHaveLength(0);
    expect(mailTo(f.hosts[0].email)[0][2]).toContain(`/booking/anfrage/${request.approvalToken}`);
  });

  it("macht den Termin mit der Zusage fest", async () => {
    const request = await createBooking(await type(), { ...customer, start: inDays(3, "11:00"), guests: ["gast@example.com"], notes: "Umbau" });
    mail.sendMail.mockClear();
    await confirmRequest(request, { userId: f.hosts[0].id, name: "Gastgeber 1" });

    expect(await stored(request.id)).toMatchObject({ status: "CONFIRMED", googleEventId: "evt-1", meetingUrl: "https://meet.example/x" });
    expect(google.createGoogleEvent.mock.calls[0][2].description).toContain("Umbau");
    expect(mailTo("kundin@example.com")[0][2]).toContain("ist bestätigt");
    expect(mailTo("gast@example.com")).toHaveLength(1);
    expect(mailTo(f.hosts[0].email)).toHaveLength(0); // hat selbst bestätigt
    await expect(confirmRequest(request)).rejects.toThrow("inzwischen beantwortet");
    await expect(declineRequest(request, { closedBy: "HOST" })).rejects.toThrow("inzwischen beantwortet");
  });

  it("nennt bei einer Ablehnung den Grund und gibt die Zeit frei", async () => {
    const et = await type();
    const request = await createBooking(et, { ...customer, start: inDays(3, "13:00") });
    mail.sendMail.mockClear();
    await declineRequest(request, { closedBy: "HOST", by: { userId: f.hosts[0].id, name: "Gastgeber 1" }, reason: "Da bin ich im Urlaub" });

    expect(await stored(request.id)).toMatchObject({ status: "DECLINED", closedBy: "HOST", cancelReason: "Da bin ich im Urlaub" });
    const [, , text] = mailTo("kundin@example.com")[0];
    expect(text).toContain("leider nicht annehmen");
    expect(text).toContain("Grund: Da bin ich im Urlaub");
    expect(mailTo(f.hosts[0].email)).toHaveLength(0);
    expect(await isFree(et, inDays(3, "13:00"))).toBe(true);
    expect(google.cancelGoogleEvent).not.toHaveBeenCalled();
  });

  it("lässt Kunden eine Anfrage ändern und zurückziehen, auch nach der Absagefrist", async () => {
    const et = await type({ changeNoticeMin: 30 * 24 * 60 });
    const request = await createBooking(et, { ...customer, start: inDays(4, "09:00") });
    const changed = await rescheduleBooking(request.manageToken, inDays(4, "15:00"));
    expect(changed).toMatchObject({ id: request.id, status: "PENDING", manageToken: request.manageToken });
    expect(await isFree(et, inDays(4, "09:00"))).toBe(true);
    // Die alte Mail hat noch die alte Zeit gezeigt: die lässt sich nicht mehr bestätigen
    await expect(confirmRequest(request)).rejects.toThrow("geändert");

    mail.sendMail.mockClear();
    await cancelBooking(request.manageToken, { reason: "Hat sich erledigt" });
    expect(await stored(request.id)).toMatchObject({ status: "DECLINED", closedBy: "CUSTOMER" });
    expect(mailTo("kundin@example.com")[0][2]).toContain("zurückgezogen");
    expect(mailTo(f.hosts[0].email)[0][2]).toContain("Grund: Hat sich erledigt");
    expect(await isFree(et, inDays(4, "15:00"))).toBe(true);
  });

  it("lässt den festen Termin gelten, bis die neue Zeit bestätigt ist", async () => {
    const et = await type();
    const fixed = await confirmRequest(await createBooking(et, { ...customer, start: inDays(5, "09:00") }));
    const request = await rescheduleBooking(fixed.manageToken, inDays(5, "15:00"));
    expect(request).toMatchObject({ status: "PENDING", rescheduledFromId: fixed.id });
    expect(bookedResult(request).keepsOldTime).toBe(true);
    expect((await stored(fixed.id)).status).toBe("CONFIRMED");
    expect(await isFree(et, inDays(5, "09:00"))).toBe(false);
    expect(await isFree(et, inDays(5, "15:00"))).toBe(false);
    await expect(rescheduleBooking(fixed.manageToken, inDays(5, "17:00"))).rejects.toThrow("schon eine neue Zeit angefragt");
    // Ging nur die Antwort verloren, kommt derselbe Wunsch noch einmal
    expect(await rescheduleBooking(fixed.manageToken, inDays(5, "15:00"))).toMatchObject({ id: request.id, status: "PENDING" });
    // Das Team bekommt dagegen nie eine offene Anfrage als verschobenen Termin zurück
    await expect(rescheduleBooking(fixed.manageToken, inDays(5, "15:00"), { byTeam: true })).rejects.toThrow("nicht mehr frei");

    // Abgelehnt: Es bleibt beim alten Termin
    mail.sendMail.mockClear();
    await declineRequest(request, { closedBy: "HOST" });
    expect(mailTo("kundin@example.com")[0][2]).toContain("Ihr bisheriger Termin bleibt bestehen");
    expect((await stored(fixed.id)).status).toBe("CONFIRMED");

    // Bestätigt: Der neue tritt an die Stelle des alten
    const second = await rescheduleBooking(fixed.manageToken, inDays(5, "17:00"));
    mail.sendMail.mockClear();
    const moved = await confirmRequest(second);
    expect((await stored(fixed.id)).status).toBe("CANCELLED");
    expect(google.cancelGoogleEvent).toHaveBeenCalledWith(expect.anything(), "primary", fixed.googleEventId, false);
    expect(moved).toMatchObject({ status: "CONFIRMED", rescheduledFromId: fixed.id });
    expect(mailTo("kundin@example.com")).toHaveLength(1);
    expect(mailTo("kundin@example.com")[0][2]).toMatch(/Wann: .*17:00[\s\S]*Bisher: .*09:00/);
  });

  it("schließt die Anfrage mit, wenn der Termin abgesagt oder vom Team verschoben wird", async () => {
    const et = await type();
    const first = await confirmRequest(await createBooking(et, { ...customer, start: inDays(6, "09:00") }));
    const open = await rescheduleBooking(first.manageToken, inDays(6, "10:00"));
    await cancelBooking(first.manageToken);
    expect(await stored(open.id)).toMatchObject({ status: "DECLINED", closedBy: "CUSTOMER" });

    const second = await confirmRequest(await createBooking(et, { ...customer, start: inDays(6, "12:00") }));
    const waiting = await rescheduleBooking(second.manageToken, inDays(6, "13:00"));
    // Das eigene Team braucht keine Bestätigung
    const moved = await rescheduleBooking(second.manageToken, inDays(6, "14:00"), { byTeam: true });
    expect(moved.status).toBe("CONFIRMED");
    expect(await stored(waiting.id)).toMatchObject({ status: "DECLINED", closedBy: "HOST" });
  });

  it("lässt die Anfrage offen, wenn der Kalender beim Bestätigen nicht erreichbar ist", async () => {
    const et = await type();
    const fixed = await confirmRequest(await createBooking(et, { ...customer, start: inDays(7, "09:00") }));
    const request = await rescheduleBooking(fixed.manageToken, inDays(7, "11:00"));
    mail.sendMail.mockClear();
    google.createGoogleEvent.mockRejectedValueOnce(new Error("Google nicht erreichbar"));
    await expect(confirmRequest(request)).rejects.toThrow("nicht im Kalender eingetragen");
    expect((await stored(request.id)).status).toBe("PENDING");
    expect((await stored(fixed.id)).status).toBe("CONFIRMED");
    expect(mail.sendMail).not.toHaveBeenCalled();
    await expect(confirmRequest(request)).resolves.toMatchObject({ status: "CONFIRMED" });
  });

  it("räumt auf, wenn in genau dem Moment der Zusage abgesagt wird", async () => {
    const request = await createBooking(await type(), { ...customer, start: inDays(7, "14:00") });
    google.createGoogleEvent.mockImplementationOnce(async () => {
      await cancelBooking(request.manageToken);
      return { eventId: "evt-spaet", meetUrl: null };
    });
    mail.sendMail.mockClear();
    await expect(confirmRequest(request)).rejects.toThrow("in diesem Moment abgesagt");
    expect((await stored(request.id)).status).toBe("CANCELLED");
    expect(google.cancelGoogleEvent).toHaveBeenCalledWith(expect.anything(), "primary", "evt-spaet", false);
    expect(mailTo("kundin@example.com").map(([, subject]) => subject)).toEqual([expect.stringContaining("Abgesagt")]);
  });

  it("lässt bei zwei Zusagen und Absagen im selben Moment nur eine gelten", async () => {
    const request = await createBooking(await type(), { ...customer, start: inDays(8, "09:00") });
    mail.sendMail.mockClear();
    const results = await Promise.allSettled([confirmRequest(request), confirmRequest(request), declineRequest(request, { closedBy: "HOST" })]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(mailTo("kundin@example.com")).toHaveLength(1);
  });

  it("macht aus einem Termin nie zwei, wenn zwei neue Zeiten im Spiel sind", async () => {
    const et = await type();
    const fixed = await confirmRequest(await createBooking(et, { ...customer, start: inDays(8, "12:00") }));
    const first = await rescheduleBooking(fixed.manageToken, inDays(8, "13:00"));
    // Während die Kundin noch eine andere Zeit anfragt, sagt der Gastgeber der ersten zu
    google.getGoogleBusy.mockImplementationOnce(async () => {
      await confirmRequest(first);
      return [];
    });
    await expect(rescheduleBooking(fixed.manageToken, inDays(8, "14:00"))).rejects.toThrow("inzwischen abgesagt oder verschoben");
    expect(await db.booking.count({ where: { eventTypeId: et.id, status: { in: ["CONFIRMED", "PENDING"] } } })).toBe(1);

    // Während das Team den Termin verschiebt, sagt jemand der Anfrage der Kundin zu
    const second = await rescheduleBooking(first.manageToken, inDays(8, "15:00"));
    google.createGoogleEvent.mockImplementationOnce(async () => {
      await expect(confirmRequest(second)).rejects.toThrow("inzwischen beantwortet");
      return { eventId: "evt-team", meetUrl: null };
    });
    const moved = await rescheduleBooking(first.manageToken, inDays(8, "16:00"), { byTeam: true });
    expect(await db.booking.findMany({ where: { eventTypeId: et.id, status: { in: ["CONFIRMED", "PENDING"] } }, select: { id: true } })).toEqual([{ id: moved.id }]);
    expect((await stored(second.id)).status).toBe("DECLINED");
  });

  it("erinnert einmal und schließt die Anfrage nach Ablauf der Frist", async () => {
    const request = await createBooking(await type(), { ...customer, start: inDays(9, "09:00") });
    const settle = (now: Date) => settleRequests({ organizationId: f.org.id, now });
    mail.sendMail.mockClear();
    await settle(new Date(Date.now() + 23 * HOUR));
    expect(mailTo(f.hosts[0].email)).toHaveLength(0);
    await Promise.all([settle(new Date(Date.now() + 25 * HOUR)), settle(new Date(Date.now() + 25 * HOUR))]);
    await settle(new Date(Date.now() + 26 * HOUR));
    const reminders = mailTo(f.hosts[0].email);
    expect(reminders).toHaveLength(1);
    expect(reminders[0][1]).toContain("Noch offen");
    expect(mailTo("kundin@example.com")).toHaveLength(0);

    mail.sendMail.mockClear();
    await settle(new Date(request.startTime.getTime() - HOUR + 1));
    expect(await stored(request.id)).toMatchObject({ status: "DECLINED", closedBy: "TIMEOUT" });
    expect(mailTo("kundin@example.com")[0][2]).toContain("nicht rechtzeitig bestätigt");
    expect(mailTo(f.hosts[0].email)[0][1]).toContain("Anfrage verfallen");
  });

  it("zählt offene Anfragen beim Tageslimit mit", async () => {
    const et = await type({ maxPerDay: 1 });
    const request = await createBooking(et, { ...customer, start: inDays(10, "09:00") });
    expect(await isFree(et, inDays(10, "15:00"))).toBe(false);
    await declineRequest(request, { closedBy: "HOST" });
    expect(await isFree(et, inDays(10, "15:00"))).toBe(true);
  });

  it("gibt Round Robin den Platz in der Reihe zurück", async () => {
    const et = await type({ mode: "ROUND_ROBIN" });
    const turns = async () => (await db.eventTypeHost.findMany({ where: { eventTypeId: et.id } })).map((h) => h.turn);
    const request = await createBooking(et, { ...customer, start: inDays(11, "09:00") });
    expect((await turns()).filter((n) => n > 0)).toHaveLength(1);
    await declineRequest(request, { closedBy: "HOST" });
    expect((await turns()).filter((n) => n > 0)).toHaveLength(0);
  });

  it("warnt, wenn inzwischen etwas anderes im Kalender steht", async () => {
    const et = await type({ mode: "COLLECTIVE" });
    const start = inDays(12, "09:00");
    const request = await createBooking(et, { ...customer, start });
    for (const h of f.hosts) forgetBusy(h.id);
    google.getGoogleBusy.mockImplementation(async (account: { userId: string }) =>
      account.userId === f.hosts[1].id ? [{ start, end: new Date(start.getTime() + HOUR) }] : [],
    );
    expect(await busyHosts((await findRequest({ id: request.id }))!)).toEqual(["Gastgeber 2"]);
  });

  it("zählt in der Statistik erst nach der Zusage", async () => {
    const before = await loadStats(f.org.id, "30", "UTC", teamTexts("DE"));
    const et = await type();
    await createBooking(et, { ...customer, start: inDays(13, "09:00") });
    const declined = await createBooking(et, { ...customer, start: inDays(13, "10:00") });
    await declineRequest(declined, { closedBy: "HOST" });
    await confirmRequest(await createBooking(et, { ...customer, start: inDays(13, "11:00") }));
    const after = await loadStats(f.org.id, "30", "UTC", teamTexts("DE"));
    expect(after.booked - before.booked).toBe(1);
    expect(after.cancelled).toBe(before.cancelled);
  });

  describe("Antwort über den Link aus der Mail", () => {
    const answer = (start: Date, reason?: string) => {
      const data = new FormData();
      data.set("start", start.toISOString());
      if (reason) data.set("reason", reason);
      return data;
    };

    it("bestätigt nur die Zeit, die auf der Seite stand", async () => {
      const request = await createBooking(await type(), { ...customer, start: inDays(14, "09:00") });
      const token = request.approvalToken!;
      await rescheduleBooking(request.manageToken, inDays(14, "10:00"));
      expect(await acceptRequest(token, null, answer(inDays(14, "09:00")))).toMatchObject({ ok: false, message: expect.stringContaining("andere Zeit gewählt") });
      expect(await acceptRequest(token, null, answer(inDays(14, "10:00")))).toMatchObject({ ok: true });
      expect((await stored(request.id)).status).toBe("CONFIRMED");
      expect(await refuseRequest(token, null, answer(inDays(14, "10:00")))).toMatchObject({ ok: false, message: expect.stringContaining("inzwischen beantwortet") });
      expect(await acceptRequest("falsch", null, answer(inDays(14, "10:00")))).toMatchObject({ ok: false, message: "Diese Anfrage gibt es nicht mehr." });
    });

    it("nennt den Namen, wenn die Person angemeldet ist", async () => {
      const et = await type({ mode: "COLLECTIVE" });
      auth.mockResolvedValue({ user: { id: f.hosts[1].id } });
      const request = await createBooking(et, { ...customer, start: inDays(14, "12:00") });
      mail.sendMail.mockClear();
      await refuseRequest(request.approvalToken!, null, answer(request.startTime, "Zu kurzfristig"));
      expect(mailTo(f.hosts[0].email)[0][2]).toContain("Gastgeber 2 hat die Anfrage von Kundin");
      expect(mailTo(f.hosts[1].email)).toHaveLength(0);
    });
  });
});
