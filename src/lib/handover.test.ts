import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const zoom = vi.hoisted(() => ({ hasZoom: vi.fn(), createZoomMeeting: vi.fn(), deleteZoomMeeting: vi.fn(), tellZoomFailed: vi.fn() }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/zoom", () => zoom);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!hasDb)("Termin im Team übergeben", async () => {
  const { db } = await import("@/lib/db");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { BOOKING_DETAILS } = await import("./bookingEffects");
  const { candidatesFor, handOver } = await import("./handover");
  const { getStartTimes, loadEventTypeById, loadEventTypeOf } = await import("./slots");
  const { handOverBooking } = await import("@/app/dashboard/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let anna: (typeof f.hosts)[number], ben: typeof anna, cem: typeof anna, dana: typeof anna;
  /** Termine, die direkt im Kalender stehen */
  const calendars = new Map<string, { start: Date; end: Date }[]>();
  const start = inDays(3, "10:00");
  const half = (from: Date) => ({ start: from, end: new Date(from.getTime() + 30 * 60_000) });

  const load = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: BOOKING_DETAILS });
  const book = async (data: Parameters<typeof f.eventType>[0] = {}, more: { guests?: string[]; start?: Date } = {}) => {
    const et = (await loadEventTypeById((await f.eventType(data)).id))!;
    const { id } = await createBooking(et, { name: "Kundin", email: "kundin@example.com", timeZone: "UTC", guests: [], start, ...more });
    vi.clearAllMocks();
    return load(id);
  };
  const by = (user: typeof anna) => ({ userId: user.id, name: user.name! });
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address).map(([, subject, text]) => ({ subject, text }));
  const notes = async (id: string) => Object.fromEntries((await candidatesFor(await load(id))).map((c) => [c.name, c.note.de]));

  beforeAll(async () => {
    f = await createFixture("uebergabe", 4);
    [anna, ben, cem, dana] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben", "Cem", "Dana"][i] } })));
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendars.clear();
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockImplementation(async (account: Account) => calendars.get(account.userId) ?? []);
    google.createGoogleEvent.mockImplementation(async (account: Account, _calendar, { withMeet }: { withMeet: boolean }) => ({
      eventId: `${account.userId}-${++n}`,
      uid: `uid-${n}`,
      meetUrl: withMeet ? `https://meet.example/${n}` : null,
    }));
    zoom.createZoomMeeting.mockImplementation(async (userId: string) => ({ meetingId: `zoom-${userId}`, joinUrl: `https://zoom.example/${userId}` }));
    zoom.hasZoom.mockImplementation(async (userId: string) => !!(await db.zoomConnection.findUnique({ where: { userId } })));
  });

  it("gibt den Termin mit Eintrag und Videokonferenz weiter, Zeit und Link des Kunden bleiben", async () => {
    const hook = await db.webhook.create({ data: { organizationId: f.org.id, url: "https://hook.example/", secret: "s", events: ["booking.reassigned", "booking.cancelled", "booking.created"] } });
    const booking = await book({}, { guests: ["gast@example.com"] });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    await handOver(booking, ben.id, by(anna), "Kennt die Akte schon");
    await db.webhook.delete({ where: { id: hook.id } });

    const now = await load(booking.id);
    expect(now).toMatchObject({ status: "CONFIRMED", hostId: ben.id, coHostIds: [], startTime: start, manageToken: booking.manageToken });
    expect(now.meetingUrl).not.toBe(booking.meetingUrl);
    expect(google.createGoogleEvent.mock.calls.map(([account]) => account.userId)).toEqual([ben.id]);
    expect(google.cancelGoogleEvent.mock.calls.map(([account, , eventId]) => [account.userId, eventId])).toEqual([[anna.id, booking.googleEventId]]);

    const [toCustomer] = mailTo("kundin@example.com");
    expect(toCustomer.subject).toContain("Neue Ansprechperson: Beratung am");
    expect(toCustomer.text).toContain("Ben übernimmt ihn für Anna");
    expect(toCustomer.text).toContain("Der Link zur Videokonferenz hat sich geändert");
    expect(toCustomer.text).toContain(now.meetingUrl);
    expect(toCustomer.text).toContain(booking.manageToken);
    expect(toCustomer.text).not.toContain("Akte");
    const [toGuest] = mailTo("gast@example.com");
    expect(toGuest.text).toContain("Ben übernimmt ihn für Anna");
    expect(toGuest.text).not.toContain(booking.manageToken);
    const [toBen] = mailTo(ben.email);
    expect(toBen.text).toContain("Anna hat dir den Termin „Beratung“ mit Kundin übergeben");
    expect(toBen.text).toContain("Kennt die Akte schon");
    expect(mailTo(anna.email)).toEqual([]);

    const hooks = (await db.job.findMany({ where: { organizationId: f.org.id, kind: "webhook" } })).map((j) => j.payload as { event: string; data: Record<string, unknown> });
    expect(hooks.map(({ event, data }) => [event, data.id, data.hostId, data.previousHostId])).toEqual([["booking.reassigned", booking.id, ben.id, anna.id]]);
  });

  it("sagt der bisherigen Person Bescheid, wenn jemand anderes übergibt", async () => {
    await db.user.updateMany({ where: { id: { in: [anna.id, ben.id] } }, data: { notifyBookings: false } });
    await handOver(await book(), ben.id, by(cem));
    expect(mailTo(anna.email)[0].text).toContain("Cem hat deinen Termin „Beratung“ mit Kundin an Ben übergeben");
    expect(mailTo(ben.email)[0].text).toContain("Cem hat dir den Termin");
    mail.sendMail.mockClear();
    await handOver(await book({}, { start: inDays(4, "10:00") }), cem.id, by(cem));
    await db.user.updateMany({ where: { id: { in: [anna.id, ben.id] } }, data: { notifyBookings: true } });
    expect(mailTo(anna.email)[0].text).toContain("Cem übernimmt deinen Termin „Beratung“ mit Kundin");
    expect(mailTo(cem.email)).toEqual([]);
  });

  it("zeigt, wer Zeit hat, und zuerst die üblichen Gastgeber", async () => {
    const booking = await book();
    await db.eventTypeHost.create({ data: { eventTypeId: booking.eventTypeId, userId: dana.id } });
    expect((await candidatesFor(booking)).map((c) => [c.name, c.able, c.note.de])).toEqual([
      ["Dana", true, "Hat Zeit"],
      ["Ben", true, "Hat Zeit, macht solche Termine sonst nicht"],
      ["Cem", true, "Hat Zeit, macht solche Termine sonst nicht"],
    ]);

    // Ein Termin direkt danach stört nicht. Den eigenen Kalender-Eintrag dieses Termins gibt es bei Eingeladenen auch.
    calendars.set(ben.id, [half(inDays(3, "10:30"))]);
    await db.schedule.update({ where: { userId: cem.id }, data: { weekly: {} } });
    calendars.set(dana.id, [half(inDays(3, "10:15"))]);
    expect((await candidatesFor(booking)).map((c) => [c.name, c.able, c.note.de])).toEqual([
      ["Ben", true, "Hat Zeit, macht solche Termine sonst nicht"],
      ["Cem", true, "Hat Zeit, aber außerhalb der eigenen Verfügbarkeit, macht solche Termine sonst nicht"],
      ["Dana", false, "Hat zu dieser Zeit schon etwas vor"],
    ]);
    const { ALWAYS } = await import("@/test/fixtures");
    await db.schedule.update({ where: { userId: cem.id }, data: { weekly: ALWAYS } });
  });

  it("nennt den Grund, warum jemand nicht übernehmen kann", async () => {
    await db.zoomConnection.createMany({ data: [anna, ben].map((u) => ({ userId: u.id, zoomUserId: "z", accessToken: "a", refreshToken: "r", expiresAt: new Date() })) });
    const booking = await book({ locationType: "ZOOM" });
    google.getGoogleBusy.mockImplementation(async (account: Account) => {
      if (account.userId === ben.id) throw new Error("Google antwortet nicht");
      return [];
    });
    const account = await db.account.findFirstOrThrow({ where: { userId: dana.id } });
    await db.account.delete({ where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } } });
    expect(await notes(booking.id)).toEqual({ Ben: "Der Kalender ist gerade nicht lesbar", Cem: "Zoom ist nicht verbunden", Dana: "Kein Kalender verbunden" });
    await db.account.create({ data: account });
    await expect(handOver(booking, cem.id, by(anna))).rejects.toThrow("Cem kann diesen Termin nicht übernehmen: Zoom ist nicht verbunden.");

    // Ist Zoom gerade gestört, bleibt alles beim Alten. Sonst stünde der Kunde ohne Link da.
    google.getGoogleBusy.mockImplementation(async () => []);
    zoom.createZoomMeeting.mockRejectedValueOnce(new Error("Zoom antwortet nicht"));
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("konnte nicht im Kalender eingetragen werden");
    expect(await load(booking.id)).toMatchObject({ hostId: anna.id, meetingUrl: `https://zoom.example/${anna.id}`, googleEventId: booking.googleEventId });
    for (const untouched of [google.createGoogleEvent, google.cancelGoogleEvent, zoom.deleteZoomMeeting, mail.sendMail]) expect(untouched).not.toHaveBeenCalled();

    // Hat die andere Person auch Zoom, bekommt der Termin ein neues Meeting und das alte verschwindet
    await handOver(booking, ben.id, by(anna));
    expect((await load(booking.id)).zoomMeetingId).toBe(`zoom-${ben.id}`);
    expect(zoom.deleteZoomMeeting.mock.calls).toEqual([[anna.id, `zoom-${anna.id}`]]);
    await db.zoomConnection.deleteMany({ where: { userId: { in: [anna.id, ben.id] } } });
  });

  it("bucht niemanden doppelt", async () => {
    const booking = await book();
    calendars.set(ben.id, [half(start)]);
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("Ben kann diesen Termin nicht übernehmen: Hat zu dieser Zeit schon etwas vor.");
    calendars.clear();
    const other = await f.eventType({ hosts: { create: { userId: ben.id } } });
    await createBooking((await loadEventTypeById(other.id))!, { name: "K", email: "k@example.com", timeZone: "UTC", guests: [], start });
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("schon etwas vor");
    expect(await load(booking.id)).toMatchObject({ hostId: anna.id, coHostIds: [] });

    // Zwei Termine zur selben Zeit an dieselbe Person: Nur einer geht durch
    const second = await book({ hosts: { create: { userId: dana.id } } });
    const results = await Promise.allSettled([handOver(booking, cem.id, by(anna)), handOver(second, cem.id, by(dana))]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await db.booking.count({ where: { hostId: cem.id, startTime: start } })).toBe(1);
  });

  it("übergibt nur, was sich übergeben lässt, und nur im eigenen Team", async () => {
    const booking = await book();
    const stranger = await createFixture("fremd");
    await expect(handOver(booking, stranger.hosts[0].id, by(anna))).rejects.toThrow("Wähle aus, wer den Termin übernimmt.");
    await stranger.remove();
    await expect(handOver(booking, anna.id, by(anna))).rejects.toThrow("Wähle aus");
    await expect(handOver(booking, "", by(anna))).rejects.toThrow("Wähle aus");
    await expect(handOver(await book({ mode: "COLLECTIVE" }, { start: inDays(5, "10:00") }), ben.id, by(anna))).rejects.toThrow("mehrere Gastgeber");
    await expect(handOver(await book({ requiresConfirmation: true }, { start: inDays(6, "10:00") }), ben.id, by(anna))).rejects.toThrow("noch nicht bestätigt");

    await db.eventType.update({ where: { id: booking.eventTypeId }, data: { requiresConfirmation: true } });
    const request = await rescheduleBooking(booking.manageToken, inDays(3, "15:00"));
    await expect(handOver(await load(booking.id), ben.id, by(anna))).rejects.toThrow("Beantworte zuerst die Anfrage");
    await cancelBooking(request.manageToken);
    await cancelBooking(booking.manageToken);
    await expect(handOver(await load(booking.id), ben.id, by(anna))).rejects.toThrow("schon abgesagt");
    // Die Seite war noch offen, während jemand abgesagt hat
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("inzwischen geändert");
  });

  it("lässt alles beim Alten, wenn der neue Eintrag nicht klappt oder der Termin gerade abgesagt wird", async () => {
    const booking = await book();
    google.createGoogleEvent.mockRejectedValueOnce(new Error("Google antwortet nicht"));
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("nicht im Kalender eingetragen");
    expect(await load(booking.id)).toMatchObject({ status: "CONFIRMED", hostId: anna.id, coHostIds: [], googleEventId: booking.googleEventId });
    expect(mail.sendMail).not.toHaveBeenCalled();

    google.createGoogleEvent.mockImplementationOnce(async () => {
      await cancelBooking(booking.manageToken);
      return { eventId: "zu-spaet", uid: null, meetUrl: null };
    });
    await expect(handOver(booking, ben.id, by(anna))).rejects.toThrow("inzwischen geändert");
    expect(google.cancelGoogleEvent.mock.calls.map((c) => c[2]).sort()).toEqual([booking.googleEventId, "zu-spaet"].sort());
    expect(await load(booking.id)).toMatchObject({ status: "CANCELLED", hostId: anna.id, coHostIds: [] });
  });

  it("zählt den Termin bei der Verteilung im Team richtig", async () => {
    const booking = await book({ mode: "ROUND_ROBIN" });
    const turns = async () => new Map((await db.eventTypeHost.findMany({ where: { eventTypeId: booking.eventTypeId } })).map((h) => [h.userId, h.turn]));
    const previous = booking.hostId;
    const next = [anna, ben].find((u) => u.id !== previous)!;
    expect((await turns()).get(previous)).toBe(1);
    await handOver(booking, next.id, by(anna));
    expect([(await turns()).get(previous), (await turns()).get(next.id)]).toEqual([0, 1]);
  });

  it("bleibt beim Verschieben bei der Person, die übernommen hat", async () => {
    const booking = await book();
    await handOver(booking, ben.id, by(anna));
    // Um 12 kann nur Anna, um 14 nur Ben
    calendars.set(ben.id, [half(inDays(3, "12:00"))]);
    calendars.set(anna.id, [half(inDays(3, "14:00"))]);
    const now = await load(booking.id);
    const et = (await loadEventTypeOf(now))!;
    const { starts } = await getStartTimes(et, inDays(3, "00:00"), inDays(4, "00:00"));
    const free = (time: string) => starts.includes(inDays(3, time).getTime() / 60_000);
    expect([free("12:00"), free("14:00")]).toEqual([false, true]);
    const moved = await rescheduleBooking(booking.manageToken, inDays(3, "14:00"));
    expect(moved.hostId).toBe(ben.id);

    // Ohne Ben gibt es wieder die Zeiten des eigentlichen Gastgebers
    const membership = await db.membership.delete({ where: { userId_organizationId: { userId: ben.id, organizationId: f.org.id } } });
    expect((await loadEventTypeOf(await load(moved.id)))!.hosts.map((h) => h.userId)).toEqual([anna.id]);
    await db.membership.create({ data: membership });
  });

  it("verschiebt nichts, was im selben Moment jemand anderes übernimmt", async () => {
    const booking = await book();
    // Ben übernimmt, während für die neue Zeit der Kundin noch die Kalender gefragt werden
    google.getGoogleBusy.mockImplementationOnce(async () => {
      await handOver(booking, ben.id, by(anna));
      return [];
    });
    await expect(rescheduleBooking(booking.manageToken, inDays(3, "15:00"))).rejects.toThrow("inzwischen abgesagt oder verschoben");
    expect(await load(booking.id)).toMatchObject({ status: "CONFIRMED", hostId: ben.id, startTime: start });
    // Sonst bliebe bei Ben ein Eintrag stehen, den niemand mehr kennt
    expect(google.createGoogleEvent.mock.calls.map(([account]) => account.userId)).toEqual([ben.id]);
    expect(google.cancelGoogleEvent.mock.calls.map((c) => c[2])).toEqual([booking.googleEventId]);
  });

  it("klärt auch einen Termin, den jemand im Kalender gelöscht hat", async () => {
    const booking = await book();
    await db.booking.update({ where: { id: booking.id }, data: { calendarGoneAt: new Date(), calendarGoneMailedAt: new Date() } });
    await handOver(await load(booking.id), ben.id, by(anna));
    expect(await load(booking.id)).toMatchObject({ hostId: ben.id, calendarGoneAt: null, calendarGoneMailedAt: null });
  });

  it("lässt nur eigene Termine übergeben, Admins alle", async () => {
    const booking = await book();
    const submit = async (user: typeof anna, role: string) => {
      session.requireMember.mockResolvedValue({ org: f.org, user, membership: { role } });
      const form = new FormData();
      form.set("id", booking.id);
      form.set("to", dana.id);
      return handOverBooking(null, form).then(
        (state) => state?.message,
        (err: { digest?: string }) => err.digest,
      );
    };
    expect(await submit(ben, "MEMBER")).toBe("Dafür fehlt dir die Berechtigung.");
    expect(await submit(anna, "MEMBER")).toContain("/dashboard/bookings?uebergeben=1");
    expect(await load(booking.id)).toMatchObject({ hostId: dana.id });
  });
});
