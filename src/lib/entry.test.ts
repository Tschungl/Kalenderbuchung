import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
type Event = { summary: string; description: string; attendees: { email: string }[] };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
const login = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => login);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!hasDb)("Termine selbst eintragen", async () => {
  const { db } = await import("@/lib/db");
  const { BOOKING_DETAILS } = await import("./bookingEffects");
  const { bookingsWhere } = await import("./bookingFilter");
  const { eraseCustomer } = await import("./customerData");
  const { findCustomer, listCustomers } = await import("./customers");
  const { hostsFor, enterableTypes, joinPath } = await import("./entry");
  const { sendFollowUps } = await import("./reminders");
  const { resetRateLimits } = await import("./security/rateLimit");
  const { enterBookingFromDashboard, moveBookingFromDashboard } = await import("@/app/dashboard/actions");
  const { GET } = await import("@/app/api/slots/route");
  const { createFixture, inDays } = await import("@/test/fixtures");

  let f: Awaited<ReturnType<typeof createFixture>>;
  let other: Awaited<ReturnType<typeof createFixture>>;
  let anna: (typeof f.hosts)[number], ben: typeof anna, cem: typeof anna;
  /** Termine, die direkt im Kalender stehen. null = nicht lesbar */
  const calendars = new Map<string, { start: Date; end: Date }[] | null>();

  beforeAll(async () => {
    f = await createFixture("eintragen", 3);
    other = await createFixture("eintragen-fremd");
    [anna, ben, cem] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben", "Cem"][i] } })));
  });
  afterAll(async () => {
    await f.remove();
    await other.remove();
  });
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    calendars.clear();
    resetRateLimits();
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockImplementation(async (account: Account) => {
      const busy = calendars.get(account.userId);
      if (busy === null) throw new Error("nicht lesbar");
      return busy ?? [];
    });
    google.createGoogleEvent.mockImplementation(async () => ({ eventId: `e${++n}`, uid: `u${n}`, meetUrl: null }));
  });

  const as = (user: typeof anna) => {
    const org = user.id === other.hosts[0].id ? other.org : f.org;
    session.requireMember.mockResolvedValue({ org, user, membership: { role: user === anna || org === other.org ? "OWNER" : "MEMBER" } });
  };
  type Fields = Record<string, string | string[]>;
  /** Schickt ein Formular ab. Geht alles gut, führt es zur Buchungsliste, und die nennt den Termin. */
  async function submit(action: typeof enterBookingFromDashboard, fields: Fields) {
    const form = new FormData();
    for (const [name, values] of Object.entries(fields)) for (const value of [values].flat()) form.append(name, value);
    try {
      return { error: (await action(null, form))?.message };
    } catch (err) {
      const id = /bookings(?:\/gruppe\/\w+)?\?(?:eingetragen|verschoben)=(\w+)/.exec((err as { digest?: string }).digest ?? "")?.[1];
      if (!id) throw err;
      return { booking: await db.booking.findUniqueOrThrow({ where: { id }, include: BOOKING_DETAILS }) };
    }
  }
  const enter = (user: typeof anna, typ: string, start: Date, fields: Fields = {}) => {
    as(user);
    return submit(enterBookingFromDashboard, { typ, start: start.toISOString(), name: "Kim", ...fields });
  };
  const mailTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address).map(([, subject, text]) => ({ subject, text }));
  const lastEvent = () => google.createGoogleEvent.mock.calls.at(-1)![2] as Event;

  it("geht auch außerhalb aller Regeln für Kunden, sogar bei einem pausierten Meeting-Typ", async () => {
    const own = { enabled: true, beyond: false, weekly: { "1": [{ start: "09:00", end: "10:00" }] } };
    const { slug } = await f.eventType({
      active: false, minNoticeMin: 40_000, maxDaysAhead: 1, bookableFrom: "2020-01-01", bookableUntil: "2020-01-31", hours: own, maxPerDay: 1, requiresConfirmation: true, durationMin: 30, moreDurations: [60],
    });
    const { booking } = await enter(anna, slug, inDays(3, "22:35"), { email: "Kim@Example.com", notes: "Plan: https://firma.de/plan", duration: "60" });
    expect(booking).toMatchObject({ status: "CONFIRMED", hostId: anna.id, enteredById: anna.id, notes: "Plan: https://firma.de/plan", startTime: inDays(3, "22:35"), endTime: inDays(3, "23:35") });
    expect(booking!.attendees).toMatchObject([{ name: "Kim", email: "kim@example.com", phone: null, timeZone: "UTC", isGuest: false }]);
    // Was das Team selbst einträgt, steht mitsamt Links im Kalender
    expect(lastEvent().description).toContain("Plan: https://firma.de/plan");
    // Der zweite Termin am selben Tag liegt über dem Limit, das nur für Kunden gilt
    expect((await enter(anna, slug, inDays(3, "08:05"))).booking).toBeDefined();
    expect(mailTo("kim@example.com")[0].subject).toContain("Bestätigt: Beratung am");
    // Wer selbst einträgt, weiß Bescheid
    expect(mailTo(anna.email)).toEqual([]);
  });

  it("sagt der Person Bescheid, für die eingetragen wurde, auch ohne Mails zu Buchungen", async () => {
    const { slug } = await f.eventType({ hosts: { create: [{ userId: ben.id }] } });
    await db.user.update({ where: { id: ben.id }, data: { notifyBookings: false } });
    const { booking } = await enter(anna, slug, inDays(3, "10:00"), { phone: "030  123456" });
    await db.user.update({ where: { id: ben.id }, data: { notifyBookings: true } });
    expect(booking).toMatchObject({ hostId: ben.id, enteredById: anna.id });
    const [toBen] = mailTo(ben.email);
    expect(toBen.subject).toContain("Neuer Termin: Beratung mit Kim am");
    expect(toBen.text).toContain("Anna hat „Beratung“ mit Kim für dich eingetragen.");
    expect(toBen.text).toContain("Kim (ohne E-Mail-Adresse)");
    expect(toBen.text).toContain("030 123456");
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
  });

  it("belegt niemanden doppelt und nennt den Grund", async () => {
    const { slug } = await f.eventType({ bufferBeforeMin: 30, bufferAfterMin: 30 });
    const bens = await f.eventType({ hosts: { create: [{ userId: ben.id }] } });
    expect((await enter(anna, slug, inDays(3, "10:00"))).booking).toBeDefined();
    expect(await enter(anna, slug, inDays(3, "10:15"))).toEqual({ error: "Du hast zu dieser Zeit schon etwas vor. Wähle eine andere." });
    // Direkt danach geht es, die Pufferzeit ist nur ein Wunsch
    expect((await enter(anna, slug, inDays(3, "10:30"))).booking).toBeDefined();
    calendars.set(ben.id, [{ start: inDays(3, "12:00"), end: inDays(3, "13:00") }]);
    expect(await enter(anna, bens.slug, inDays(3, "12:45"))).toEqual({ error: "Ben hat zu dieser Zeit schon etwas vor. Wähle eine andere." });
    calendars.set(ben.id, null);
    expect((await enter(anna, bens.slug, inDays(3, "15:00"))).error).toMatch(/^Der Kalender von Ben ist nicht verbunden oder antwortet gerade nicht\./);
    calendars.set(anna.id, null);
    expect((await enter(anna, slug, inDays(3, "15:00"))).error).toMatch(/^Dein Kalender ist nicht verbunden/);
    expect(await db.booking.count({ where: { organizationId: f.org.id } })).toBe(2);
  });

  it("nimmt im Team die gewünschte Person, sonst die nächste", async () => {
    const { id, slug } = await f.eventType({ mode: "ROUND_ROBIN" });
    const turns = async () => Object.fromEntries((await db.eventTypeHost.findMany({ where: { eventTypeId: id } })).map((h) => [h.userId, h.turn > 0]));
    expect((await enter(anna, slug, inDays(3, "10:00"), { bei: cem.id })).booking).toMatchObject({ hostId: cem.id });
    // Cem war schon dran
    expect(await turns()).toEqual({ [anna.id]: false, [ben.id]: false, [cem.id]: true });
    expect((await enter(anna, slug, inDays(3, "10:00"), { bei: cem.id })).error).toBe("Cem hat zu dieser Zeit schon etwas vor. Wähle eine andere.");
    const first = (await enter(anna, slug, inDays(3, "10:00"))).booking!.hostId;
    const second = (await enter(anna, slug, inDays(3, "10:00"))).booking!.hostId;
    expect([first, second].sort()).toEqual([anna.id, ben.id].sort());
    expect((await enter(anna, slug, inDays(3, "10:00"))).error).toBe("Zu dieser Zeit hat niemand Zeit. Wähle eine andere.");
  });

  it("trägt in einen Kurs ein, solange Plätze frei sind", async () => {
    const et = await f.eventType({ title: "Yoga", seats: 2, active: false, maxPerDay: 1 });
    const start = inDays(4, "10:00");
    const { booking: kim } = await enter(anna, et.slug, start);
    const { booking: alex } = await enter(anna, et.slug, start, { name: "Alex", email: "alex@example.com" });
    expect(kim!.groupId).toBeTruthy();
    expect(alex!.groupId).toBe(kim!.groupId);
    expect(google.createGoogleEvent).toHaveBeenCalledTimes(1);
    expect(await enter(anna, et.slug, start, { name: "Toni" })).toEqual({ error: "Zu dieser Zeit sind alle 2 Plätze belegt. Wähle eine andere." });
    // Kurz danach läuft der Kurs noch, einen zweiten kann dieselbe Person nicht halten
    expect((await enter(anna, et.slug, inDays(4, "10:15"), { name: "Toni" })).error).toContain("Du hast zu dieser Zeit schon etwas vor.");
  });

  it("führt vom Kurs zum Eintragen bei genau dieser Person", async () => {
    const start = inDays(4, "10:00");
    const [round, solo, both] = [{ mode: "ROUND_ROBIN" as const, slug: "kurs", hosts: [{ userId: anna.id }, { userId: ben.id }] }, { mode: "SINGLE" as const, slug: "kurs", hosts: [{ userId: ben.id }] }, { mode: "COLLECTIVE" as const, slug: "kurs", hosts: [{ userId: anna.id }, { userId: ben.id }] }];
    const at = (hostId: string) => ({ hostId, startTime: start });
    const path = `/dashboard/bookings/neu?typ=kurs&start=${encodeURIComponent(start.toISOString())}`;
    expect(joinPath(round, at(ben.id), anna.id, "OWNER")).toBe(`${path}&bei=${ben.id}`);
    expect(joinPath(round, at(ben.id), ben.id, "MEMBER")).toBe(`${path}&bei=${ben.id}`);
    expect(joinPath(round, at(anna.id), ben.id, "MEMBER")).toBeNull();
    expect(joinPath(both, at(anna.id), ben.id, "MEMBER")).toBe(path);
    // Cem vertritt Ben: Das Team kommt an den Termin, ohne eine Person zu wählen
    expect(joinPath(solo, at(cem.id), anna.id, "OWNER")).toBe(path);
    expect(joinPath(round, at(cem.id), anna.id, "OWNER")).toBe(path);
    expect(joinPath(round, at(cem.id), ben.id, "MEMBER")).toBeNull();
    expect(joinPath(solo, at(cem.id), cem.id, "MEMBER")).toBeNull();

    const et = await f.eventType({ mode: "ROUND_ROBIN", seats: 3 });
    const { booking } = await enter(anna, et.slug, start, { bei: ben.id });
    const { booking: next } = await enter(ben, et.slug, start, { name: "Alex", bei: ben.id });
    expect(next).toMatchObject({ hostId: ben.id, groupId: booking!.groupId });
    // Cem fängt zur selben Zeit seinen eigenen Kurs an
    const { booking: other } = await enter(cem, et.slug, start, { name: "Toni", bei: cem.id });
    expect(other!.hostId).toBe(cem.id);
    expect(other!.groupId).not.toBe(booking!.groupId);
  });

  it("lässt Mitglieder nur für sich selbst eintragen", async () => {
    const annas = await f.eventType();
    const team = await f.eventType({ mode: "ROUND_ROBIN" });
    const together = await f.eventType({ mode: "COLLECTIVE" });
    const forbidden = { error: "Für diese Person darfst du keine Termine eintragen." };
    expect(await enter(ben, annas.slug, inDays(3, "10:00"))).toEqual(forbidden);
    expect(await enter(ben, team.slug, inDays(3, "10:00"), { bei: anna.id })).toEqual(forbidden);
    expect((await enter(ben, team.slug, inDays(3, "10:00"))).booking).toMatchObject({ hostId: ben.id });
    expect((await enter(ben, together.slug, inDays(3, "12:00"))).booking).toMatchObject({ enteredById: ben.id });
    expect((await enter(ben, together.slug, inDays(3, "12:15"))).error).toBe("Zu dieser Zeit haben nicht alle Gastgeber Zeit. Wähle eine andere.");
    expect(await enter(other.hosts[0], annas.slug, inDays(3, "10:00"))).toEqual({ error: "Diesen Meeting-Typ gibt es nicht mehr." });
    const slugs = async (user: typeof anna, role: string) => (await enterableTypes(f.org.id, user.id, role)).map((t) => t.slug);
    expect(await slugs(ben, "MEMBER")).toEqual(expect.arrayContaining([team.slug, together.slug]));
    expect(await slugs(ben, "MEMBER")).not.toContain(annas.slug);
    expect(await slugs(ben, "ADMIN")).toContain(annas.slug);
    // Beim Einzeltermin zählt nur der erste Gastgeber
    expect(hostsFor({ mode: "SINGLE", hosts: [{ userId: "a" }, { userId: "b" }] }, "b", "MEMBER")).toEqual([]);
  });

  it("prüft die Angaben mit verständlichen Meldungen", async () => {
    const { slug } = await f.eventType();
    const at = inDays(3, "10:00");
    const problem = async (fields: Fields, start = at) => (await enter(anna, slug, start, fields)).error;
    expect(await problem({ start: "" })).toBe("Wähle zuerst eine Zeit aus.");
    expect(await problem({}, new Date(Date.now() - 60_000))).toBe("Diese Zeit ist schon vorbei.");
    expect(await problem({}, inDays(3, "10:07"))).toContain("in Schritten von fünf Minuten");
    expect(await problem({}, inDays(800, "10:00"))).toContain("höchstens zwei Jahre");
    expect(await problem({ name: " " })).toBe("Gib an, für wen der Termin ist.");
    expect(await problem({ name: "Gewinn auf https://böse.example" })).toContain("ohne Internetadresse");
    expect(await problem({ email: "kim@" })).toContain("nicht vollständig");
    expect(await problem({ phone: "null-drei-null" })).toContain("vollständige Telefonnummer");
    expect(await problem({ duration: "45" })).toContain("Diese Dauer gibt es nicht mehr");
    expect(await db.booking.count({ where: { organizationId: f.org.id } })).toBe(0);
  });

  it("lässt Fragen offen, merkt sich die Telefonnummer und lädt genannte Personen ein", async () => {
    const intake = {
      enabled: true, mode: "chat",
      questions: [
        { id: "tel", text: "Rückrufnummer?", kind: "phone", required: true },
        { id: "ziel", text: "Worum geht es?", kind: "text", required: true },
        { id: "agb", text: "Einverstanden?", kind: "checkbox", required: false },
        { id: "wer", text: "Wer kommt mit?", kind: "participant", required: true },
      ],
    };
    const { slug } = await f.eventType({ intake, maxGuests: 0 });
    const { booking } = await enter(anna, slug, inDays(3, "10:00"), { frage_tel: "+49 (0)30 5550123", frage_wer: "Petra@Example.com", frage_wer_name: "Petra" });
    expect(booking!.intakeAnswers).toEqual([
      { questionId: "tel", question: "Rückrufnummer?", answer: "+49 (0)30 5550123" },
      { questionId: "wer", question: "Wer kommt mit?", answer: "Petra <petra@example.com>" },
    ]);
    expect(booking!.attendees).toMatchObject([{ name: "Kim", phone: "+49 (0)30 5550123" }, { name: "Petra", email: "petra@example.com", isGuest: true }]);
    // Im Kalender steht die Nummer nur einmal, und ohne Adresse ist Kim nicht eingeladen
    expect(lastEvent().description.match(/5550123/g)).toHaveLength(1);
    expect(lastEvent().attendees.map((a) => a.email)).toEqual(["petra@example.com"]);
    expect(mailTo("petra@example.com")).toHaveLength(1);
  });

  it("führt Kunden ohne Adresse unter Name und Nummer und löscht sie auch so", async () => {
    const { slug, id } = await f.eventType({ followUp: { enabled: true, afterMin: 0, askFirst: false, subject: "Danke", text: "Bis bald" } });
    const first = (await enter(anna, slug, inDays(3, "10:00"), { phone: "030 111111" })).booking!;
    const kunde = first.attendees[0].id;
    // Ein weiterer Termin über die Kundenseite, die Nummer anders notiert
    const second = (await enter(anna, slug, inDays(4, "10:00"), { phone: "+49 (0)30 11 11 11", kunde })).booking!;
    const namesake = (await enter(anna, slug, inDays(5, "10:00"), { phone: "030 222222" })).booking!;
    const nameless = (await enter(anna, slug, inDays(6, "10:00"))).booking!;
    const access = { organizationId: f.org.id };
    expect((await listCustomers(access, "", 10)).map((c) => [c.name, c.phone, c.bookings])).toEqual([["Kim", null, 1], ["Kim", "030 222222", 1], ["Kim", "+49 (0)30 11 11 11", 2]]);
    for (const query of ["111111", "030/1111", "+49 30 11 11"]) {
      expect(await listCustomers(access, query, 10), query).toHaveLength(1);
      expect(await db.booking.count({ where: bookingsWhere(access, { view: "kommend", host: "", query }) }), query).toBe(2);
    }
    const customer = (await findCustomer(access, kunde))!;
    expect(customer.bookings.map((b) => b.id)).toEqual([second.id, first.id]);
    expect((await findCustomer(access, nameless.attendees[0].id))!.bookings.map((b) => b.id)).toEqual([nameless.id]);

    // Nach dem Termin geht nichts raus, denn es gibt keine Adresse
    await db.booking.updateMany({ where: { eventTypeId: id }, data: { startTime: new Date(Date.now() - 40 * 60_000), endTime: new Date(Date.now() - 10 * 60_000) } });
    vi.clearAllMocks();
    expect(await sendFollowUps({ organizationId: f.org.id })).toBe(0);

    await eraseCustomer(f.org.id, customer);
    const left = await db.booking.findMany({ where: { organizationId: f.org.id }, include: { attendees: true } });
    expect(Object.fromEntries(left.map((b) => [b.id, b.attendees.length]))).toEqual({ [first.id]: 0, [second.id]: 0, [namesake.id]: 1, [nameless.id]: 1 });
  });

  it("nimmt Zeitzone und Sprache eines bekannten Kunden, aber nur aus dem eigenen Haus", async () => {
    const { slug } = await f.eventType();
    // Zu wählen gibt es sie nur, wenn sonst der Browser des Kunden entscheidet
    await db.organization.update({ where: { id: f.org.id }, data: { language: null } });
    const known = (await enter(anna, slug, inDays(3, "10:00"), { email: "kim@example.com", language: "EN" })).booking!;
    await db.organization.update({ where: { id: f.org.id }, data: { language: "DE" } });
    expect(known.language).toBe("EN");
    await db.attendee.update({ where: { id: known.attendees[0].id }, data: { timeZone: "Asia/Tokyo" } });
    const next = (await enter(anna, slug, inDays(4, "10:00"), { email: "kim@example.com", kunde: known.attendees[0].id })).booking!;
    expect(next.attendees[0].timeZone).toBe("Asia/Tokyo");
    const foreign = await other.eventType();
    as(other.hosts[0]);
    const theirs = await submit(enterBookingFromDashboard, { typ: foreign.slug, start: inDays(4, "10:00").toISOString(), name: "Kim", kunde: known.attendees[0].id });
    expect(theirs.booking!.attendees[0].timeZone).toBe("UTC");
    // Steht die Sprache fest, zählt die Auswahl nicht
    const english = await f.eventType({ language: "EN" });
    expect((await enter(anna, english.slug, inDays(5, "10:00"), { language: "DE" })).booking!.language).toBe("EN");
  });

  it("verschiebt auf jede freie Zeit und sagt, wer es war", async () => {
    const { slug } = await f.eventType({ hosts: { create: [{ userId: ben.id }] }, changeNoticeMin: 100_000 });
    const old = (await enter(anna, slug, inDays(3, "10:00"), { email: "kim@example.com", phone: "030 1234567" })).booking!;
    vi.clearAllMocks();
    as(anna);
    const { booking } = await submit(moveBookingFromDashboard, { id: old.id, start: inDays(3, "10:15").toISOString() });
    expect(booking).toMatchObject({ status: "CONFIRMED", hostId: ben.id, rescheduledFromId: old.id, startTime: inDays(3, "10:15"), enteredById: anna.id });
    expect(booking!.attendees[0]).toMatchObject({ email: "kim@example.com", phone: "030 1234567" });
    expect(mailTo(ben.email)[0].text).toContain("Anna hat den Termin „Beratung“ mit Kim verschoben.");
    expect(mailTo("kim@example.com")).toHaveLength(1);
    expect(await submit(moveBookingFromDashboard, { id: old.id, start: inDays(3, "12:00").toISOString() })).toEqual({ error: "Dieser Termin lässt sich nicht mehr verschieben." });
    calendars.set(ben.id, [{ start: inDays(3, "14:00"), end: inDays(3, "15:00") }]);
    expect(await submit(moveBookingFromDashboard, { id: booking!.id, start: inDays(3, "14:30").toISOString() })).toEqual({ error: "Ben hat zu dieser Zeit schon etwas vor. Wähle eine andere." });
    as(cem);
    expect(await submit(moveBookingFromDashboard, { id: booking!.id, start: inDays(3, "16:00").toISOString() })).toEqual({ error: "Dafür fehlt dir die Berechtigung." });
  });

  it("zeigt freie Zeiten ohne die Regeln für Kunden nur dem eigenen Team", async () => {
    const { slug } = await f.eventType({ mode: "ROUND_ROBIN", maxDaysAhead: 1, slotStepMin: 60 });
    const day = { from: inDays(5, "08:00").toISOString(), to: inDays(5, "12:00").toISOString() };
    let caller = 0;
    const ask = async (userId: string | null, more: Record<string, string>) => {
      login.auth.mockResolvedValue(userId ? { user: { id: userId } } : null);
      const res = await GET(new Request(`http://test/api/slots?${new URLSearchParams({ org: f.org.slug, event: slug, ...day, ...more })}`, { headers: { "x-forwarded-for": `10.0.0.${++caller}` } }));
      return res.ok ? ((await res.json()) as { starts: number[] }).starts.length : res.status;
    };
    expect(await ask(null, {})).toBe(0);
    expect(await ask(null, { team: "alle" })).toBe(404);
    expect(await ask(other.hosts[0].id, { team: "alle" })).toBe(404);
    expect(await ask(anna.id, { team: "alle" })).toBe(4);
    calendars.set(ben.id, [{ start: inDays(5, "08:00"), end: inDays(5, "10:00") }]);
    const { forgetBusy } = await import("./busyCache");
    forgetBusy(ben.id);
    expect(await ask(anna.id, { team: ben.id })).toBe(2);
    expect(await ask(ben.id, { team: "alle" })).toBe(2);
    expect(await ask(ben.id, { team: anna.id })).toBe(404);

    const { booking } = await enter(anna, slug, inDays(5, "09:00"), { bei: anna.id });
    const move = booking!.manageToken;
    expect(await ask(null, { move, team: "alle" })).toBe(404);
    expect(await ask(ben.id, { move, team: "alle" })).toBe(404);
    expect(await ask(anna.id, { move, team: "alle" })).toBe(3);
    expect(await ask(other.hosts[0].id, { move, team: "alle", org: other.org.slug })).toBe(404);
  });
});
