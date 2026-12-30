import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeeklyHours } from "./availability";
import type { CheckedDate } from "./series";

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
type Event = { start: Date; end: Date; quiet?: boolean; attendees: { email: string }[] };
type Busy = { start: Date; end: Date };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: unknown[]) => true) }));
const hook = vi.hoisted(() => ({ postToCustomer: vi.fn(async (..._args: string[]) => 200) }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
const login = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/lib/security/outbound", async (orig) => ({ ...(await orig<typeof import("@/lib/security/outbound")>()), ...hook }));
vi.mock("@/auth", () => login);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!hasDb)("Serientermine", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, rescheduleBooking } = await import("./booking");
  const { forgetBusy } = await import("./busyCache");
  const { resetRateLimits } = await import("./security/rateLimit");
  const { MAX_SERIES } = await import("./seriesDates");
  const { loadEventTypeById } = await import("./slots");
  const { cancelBookingFromDashboard, cancelSeriesFromDashboard, enterBookingFromDashboard } = await import("@/app/dashboard/actions");
  const { GET } = await import("@/app/api/slots/at/route");
  const { createFixture, inDays } = await import("@/test/fixtures");

  let f: Awaited<ReturnType<typeof createFixture>>;
  let anna: (typeof f.hosts)[number], ben: typeof anna;
  /** Was in den Kalendern steht */
  const busy = new Map<string, Busy[]>();
  /** An diesen Tagen lehnt Google neue Einträge ab */
  let broken: string[] = [];

  beforeAll(async () => {
    f = await createFixture("serie", 2);
    [anna, ben] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben"][i] } })));
    await db.webhook.create({ data: { organizationId: f.org.id, url: "https://hook.example/", secret: "s", events: ["booking.created", "booking.cancelled"] } });
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    await db.schedule.updateMany({ where: { userId: { in: [anna.id, ben.id] } }, data: { overrides: [], holidays: null } });
    busy.clear();
    broken = [];
    resetRateLimits();
    vi.clearAllMocks();
    for (const { id } of [anna, ben]) forgetBusy(id);
    let n = 0;
    google.getGoogleBusy.mockImplementation(async (account: Account) => busy.get(account.userId) ?? []);
    google.createGoogleEvent.mockImplementation(async (account: Account, _calendar, { start, end }: Event) => {
      if (broken.includes(start.toISOString().slice(0, 10))) throw new Error("Google streikt");
      busy.set(account.userId, [...(busy.get(account.userId) ?? []), { start, end }]);
      return { eventId: `e${++n}`, uid: `u${n}`, meetUrl: `https://meet.example/${n}` };
    });
    as(anna, "OWNER");
  });

  const as = (user: typeof anna, role: string) => {
    session.requireMember.mockResolvedValue({ org: f.org, user, membership: { role } });
    login.auth.mockResolvedValue({ user: { id: user.id } });
  };
  /** Jede Woche zur selben Zeit, ab in 7 Tagen */
  const weekly = (count: number, time = "10:00") => Array.from({ length: count }, (_, i) => inDays(7 * (i + 1), time));
  type Fields = Record<string, string | string[]>;
  /** Schickt ein Formular ab und liefert, wohin es danach geht, oder die Meldung */
  async function submit(action: typeof enterBookingFromDashboard, fields: Fields) {
    const form = new FormData();
    for (const [name, values] of Object.entries(fields)) for (const value of [values].flat()) form.append(name, value);
    try {
      return (await action(null, form))!.message;
    } catch (err) {
      const target = (err as { digest?: string }).digest?.split(";")[2];
      if (!target) throw err;
      return new URL(target, "http://app");
    }
  }
  const enter = (typ: string, starts: Date[], fields: Fields = {}) =>
    submit(enterBookingFromDashboard, { typ, start: starts.map((s) => s.toISOString()), name: "Kim", email: "kim@example.com", ...fields });
  const stored = () => db.booking.findMany({ where: { organizationId: f.org.id }, orderBy: { startTime: "asc" }, include: { attendees: true } });
  const inbox = () => mail.sendMail.mock.calls.map(([to, subject, text, html, options]) => ({ to, subject, text, html, ...(options as object) }) as { to: string; subject: string; text: string; html: string; calendarFile?: string });
  const hooks = () => hook.postToCustomer.mock.calls.map(([, body]) => JSON.parse(body) as { event: string; data: { seriesId: string } });

  it("trägt alle Termine ein und schreibt jedem nur eine Mail", async () => {
    const { slug } = await f.eventType({ hosts: { create: [{ userId: ben.id }] } });
    const starts = weekly(5);
    const target = await enter(slug, [...starts, starts[1]], { notes: "Knie" });
    const bookings = await stored();
    expect(bookings.map((b) => b.startTime)).toEqual(starts);
    expect(new Set(bookings.map((b) => b.seriesId)).size).toBe(1);
    expect(bookings.every((b) => b.seriesId && b.status === "CONFIRMED" && b.googleEventId && b.enteredById === anna.id && b.notes === "Knie")).toBe(true);
    expect((target as URL).pathname + (target as URL).search).toBe(`/dashboard/bookings?eingetragen=${bookings[0].id}`);
    // Vom Kalender kommt keine Einladung, die Termine liegen der Mail bei
    expect(google.createGoogleEvent.mock.calls.map(([, , event]) => (event as Event).quiet)).toEqual(Array(5).fill(true));
    const mails = inbox();
    expect(mails.map((m) => m.to).sort()).toEqual([ben.email, "kim@example.com"].sort());
    const toKim = mails.find((m) => m.to === "kim@example.com")!;
    expect(toKim.subject).toMatch(/^Bestätigt: Beratung, 5 Termine ab \d+\. \S+ \d{4}$/);
    for (const { manageToken, meetingUrl } of bookings) {
      expect(toKim.text).toContain(manageToken);
      expect(toKim.text).toContain(meetingUrl);
    }
    expect(toKim.calendarFile?.match(/BEGIN:VEVENT/g)).toHaveLength(5);
    const toBen = mails.find((m) => m.to === ben.email)!;
    expect(toBen.text).toContain("Anna hat 5 Termine „Beratung“ mit Kim für dich eingetragen.");
    expect(toBen.text).toContain("Anliegen: Knie");
    expect(hooks().map(({ event, data }) => [event, data.seriesId])).toEqual(Array(5).fill(["booking.created", bookings[0].seriesId]));
  });

  it("lässt weg, was inzwischen belegt ist, und nennt es danach", async () => {
    const { slug } = await f.eventType();
    const starts = weekly(5);
    busy.set(anna.id, [{ start: starts[1], end: new Date(starts[1].getTime() + 60_000) }]);
    broken = [starts[3].toISOString().slice(0, 10)];
    vi.spyOn(console, "error").mockImplementation(() => {});
    const target = (await enter(slug, starts)) as URL;
    vi.mocked(console.error).mockRestore();
    expect((await stored()).map((b) => b.startTime)).toEqual([starts[0], starts[2], starts[4]]);
    expect(target.searchParams.get("fehlen")).toBe([starts[1], starts[3]].map((s) => s.toISOString()).join());
    expect(inbox()[0].subject).toContain("3 Termine ab");
  });

  it("schickt die übliche Bestätigung, wenn nur einer übrig bleibt, und sonst den genauen Grund", async () => {
    const { slug } = await f.eventType();
    const starts = weekly(2);
    busy.set(anna.id, [{ start: starts[0], end: new Date(starts[0].getTime() + 60_000) }]);
    await enter(slug, starts);
    expect((await stored()).map((b) => b.startTime)).toEqual([starts[1]]);
    const [toKim] = inbox();
    expect(toKim.subject).toContain("Bestätigt: Beratung am");
    // Ohne Einladung vom Kalender lässt sich der Termin aus der Mail eintragen
    expect(toKim.html).toContain("In den eigenen Kalender eintragen");
    expect(toKim.calendarFile).toContain("BEGIN:VEVENT");
    expect(await enter(slug, starts)).toBe("Du hast zu dieser Zeit schon etwas vor. Wähle eine andere.");
  });

  it("prüft die Angaben und will bei einem Team wissen, wer übernimmt", async () => {
    const { slug } = await f.eventType({ mode: "ROUND_ROBIN" });
    expect(await enter(slug, weekly(2))).toBe("Für eine Serie wähle zuerst aus, bei wem sie stattfindet.");
    expect(await enter(slug, weekly(MAX_SERIES + 1))).toBe("Auf einmal lassen sich höchstens 26 Termine eintragen.");
    expect(await enter(slug, [inDays(7, "10:00"), inDays(-7, "10:00")], { bei: ben.id })).toBe("Diese Zeit ist schon vorbei.");
    expect(await enter(slug, [])).toBe("Wähle zuerst eine Zeit aus.");
    expect(await stored()).toEqual([]);
    await enter(slug, weekly(2), { bei: ben.id });
    expect((await stored()).map((b) => b.hostId)).toEqual([ben.id, ben.id]);
    // Beide zählen, wenn es darum geht, wer als Nächstes dran ist
    const hosts = await db.eventTypeHost.findMany({ where: { eventType: { slug, organizationId: f.org.id } }, orderBy: { turn: "asc" } });
    expect(hosts.map((h) => h.userId)).toEqual([anna.id, ben.id]);
  });

  it("belegt in jedem Kurs einen Platz", async () => {
    const et = (await loadEventTypeById((await f.eventType({ title: "Yoga", seats: 2 })).id))!;
    const starts = weekly(3);
    const other = { timeZone: "UTC", guests: [] };
    await createBooking(et, { ...other, name: "Lea", email: "lea@example.com", start: starts[0] });
    // Der zweite Kurs ist schon voll
    for (const name of ["Paul", "Mia"]) await createBooking(et, { ...other, name, email: `${name.toLowerCase()}@example.com`, start: starts[1] });
    vi.clearAllMocks();
    const target = (await enter(et.slug, starts)) as URL;
    const own = (await stored()).filter((b) => b.seriesId);
    expect(own.map((b) => b.startTime)).toEqual([starts[0], starts[2]]);
    expect(own.every((b) => b.groupId)).toBe(true);
    expect(target.pathname).toBe("/dashboard/bookings");
    expect(target.searchParams.get("fehlen")).toBe(starts[1].toISOString());
    // Zum ersten Kurs gab es den Eintrag im Kalender schon
    expect(google.createGoogleEvent).toHaveBeenCalledTimes(1);
    expect(inbox().filter((m) => m.to === "kim@example.com")).toHaveLength(1);
  });

  it("sagt ab einem Termin alle folgenden auf einmal ab", async () => {
    const { slug } = await f.eventType({ hosts: { create: [{ userId: ben.id }] } });
    await enter(slug, weekly(5));
    const [first, second, , , last] = await stored();
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    // Einer davon ist inzwischen verschoben und gehört trotzdem noch dazu
    const moved = await rescheduleBooking(last.manageToken, inDays(36, "12:00"), { by: { userId: anna.id, name: "Anna" } });
    expect(moved.seriesId).toBe(first.seriesId);
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    vi.clearAllMocks();

    expect(await submit(cancelSeriesFromDashboard, { id: second.id, reason: " Umzug " })).toBe("4 Termine abgesagt");
    const after = await stored();
    expect(after.filter((b) => b.status === "CONFIRMED").map((b) => b.id)).toEqual([first.id]);
    expect(after.find((b) => b.id === moved.id)).toMatchObject({ status: "CANCELLED", closedBy: "HOST", cancelReason: "Umzug" });
    expect(google.cancelGoogleEvent.mock.calls.map((call) => call[3])).toEqual(Array(4).fill(true));
    const mails = inbox();
    expect(mails.map((m) => m.to).sort()).toEqual([ben.email, "kim@example.com"].sort());
    const toKim = mails.find((m) => m.to === "kim@example.com")!;
    expect(toKim.subject).toContain("Abgesagt: Beratung, 4 Termine ab");
    expect(toKim.text).toContain("Grund: Umzug");
    expect(toKim.text).not.toContain(second.manageToken);
    expect(mails.find((m) => m.to === ben.email)!.text).toContain("Anna hat 4 Termine „Beratung“ mit Kim abgesagt:");
    expect(hooks().map((h) => h.event)).toEqual(Array(4).fill("booking.cancelled"));
    expect(await submit(cancelSeriesFromDashboard, { id: second.id })).toBe("Diese Termine sind schon abgesagt");
  });

  it("sagt mit der üblichen Mail ab, wenn es nur noch einer ist, und lässt fremde Termine stehen", async () => {
    const { slug } = await f.eventType();
    await enter(slug, weekly(3));
    const [first, second, third] = await stored();
    // Ben hat den mittleren übernommen und ist kein Admin
    await db.booking.update({ where: { id: second.id }, data: { hostId: ben.id } });
    vi.clearAllMocks();
    as(ben, "MEMBER");
    expect(await submit(cancelSeriesFromDashboard, { id: first.id })).toBe("Dafür fehlt dir die Berechtigung.");
    expect(await submit(cancelSeriesFromDashboard, { id: second.id })).toBe("Termin abgesagt");
    expect((await stored()).map((b) => b.status)).toEqual(["CONFIRMED", "CANCELLED", "CONFIRMED"]);
    expect(inbox().map((m) => m.subject)).toEqual([expect.stringContaining("Abgesagt: Beratung am"), expect.stringContaining("Abgesagt: Beratung am")].slice(0, inbox().length));
    // Auch eine einzelne Absage lässt den Rest stehen
    as(anna, "OWNER");
    expect(await submit(cancelBookingFromDashboard, { id: first.id })).toBe("Termin abgesagt");
    expect((await stored()).map((b) => b.status)).toEqual(["CANCELLED", "CANCELLED", "CONFIRMED"]);
    expect(third.seriesId).toBe(first.seriesId);
  });

  describe("Prüfung der Tage", () => {
    const check = async (slug: string, starts: Date[], more: Record<string, string> = {}) => {
      const params = new URLSearchParams([...Object.entries({ org: f.org.slug, event: slug, team: "alle", duration: "30", ...more }), ...starts.map((s) => ["at", s.toISOString()])]);
      const res = await GET(new Request(`http://app/api/slots/at?${params}`));
      return { status: res.status, dates: ((await res.json()) as { dates?: CheckedDate[] }).dates };
    };

    it("kennt belegte Tage, Feiertage und Urlaub und fragt den Kalender dafür nur ein paar Mal", async () => {
      const { slug } = await f.eventType({ minNoticeMin: 100_000, maxDaysAhead: 1 });
      const starts = weekly(MAX_SERIES, "22:00");
      busy.set(anna.id, [{ start: starts[2], end: new Date(starts[2].getTime() + 10 * 60_000) }]);
      const day = (date: Date) => date.toISOString().slice(0, 10);
      await db.schedule.update({ where: { userId: anna.id }, data: { overrides: [{ date: day(starts[4]), intervals: [] }], weekly: {} satisfies WeeklyHours } });
      const { dates } = await check(slug, starts);
      expect(dates).toHaveLength(MAX_SERIES);
      expect(dates!.map((d) => d.free)).toEqual(starts.map((_, i) => i !== 2));
      expect(dates!.map((d) => d.note?.de).filter(Boolean)).toEqual(["Nicht da"]);
      expect(dates![4]).toEqual({ free: true, note: { de: "Nicht da", en: "Away" } });
      expect(google.getGoogleBusy.mock.calls.length).toBeLessThanOrEqual(6);
    });

    it("nennt bei mehreren Gastgebern, wer nicht da ist", async () => {
      const { slug } = await f.eventType({ mode: "COLLECTIVE" });
      const [start] = weekly(1);
      await db.schedule.update({ where: { userId: ben.id }, data: { overrides: [{ date: start.toISOString().slice(0, 10), intervals: [] }] } });
      expect((await check(slug, [start])).dates).toEqual([{ free: true, note: { de: "Nicht da (Ben)", en: "Away (Ben)" } }]);
      busy.set(ben.id, [{ start, end: new Date(start.getTime() + 60_000) }]);
      forgetBusy(ben.id);
      expect((await check(slug, [start])).dates![0].free).toBe(false);
    });

    it("antwortet nur dem eigenen Team und nur auf sinnvolle Fragen", async () => {
      const { slug } = await f.eventType();
      expect((await check(slug, [])).status).toBe(400);
      expect((await check(slug, weekly(MAX_SERIES + 1))).status).toBe(400);
      expect((await check(slug, weekly(1), { duration: "45" })).status).toBe(404);
      expect((await check(slug, weekly(1), { team: ben.id })).status).toBe(404);
      login.auth.mockResolvedValue(null);
      expect((await check(slug, weekly(1))).status).toBe(404);
      expect(google.getGoogleBusy).not.toHaveBeenCalled();
    });
  });
});
