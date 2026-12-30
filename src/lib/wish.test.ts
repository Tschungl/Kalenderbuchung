import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hostFrom, hostParam } from "./wish";

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: vi.fn(async () => true) }));
const auth = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
vi.mock("@/auth", () => ({ auth }));

describe("Person aus dem Link", () => {
  const options = [{ id: "h1", name: "Anna Müller" }, { id: "h2", name: "Ben Koch" }, { id: "h3", name: "Ben Koch" }, { id: "h4", name: "李娜" }];

  it("findet sie am Namen, in jeder Schreibweise, oder an der Kennung", () => {
    expect(["anna-mueller", "Anna Müller", "ANNA-MUELLER", "h1"].map((text) => hostFrom(options, text))).toEqual(["h1", "h1", "h1", "h1"]);
    expect([undefined, "", "anna", "李", "-"].map((text) => hostFrom(options, text))).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("nimmt für den Link die Kennung, wenn der Name nicht eindeutig ist oder sich nicht schreiben lässt", () => {
    expect(options.map((o) => hostParam(options, o))).toEqual(["anna-mueller", "h2", "h3", "h4"]);
    expect(options.map((o) => hostFrom(options, hostParam(options, o)))).toEqual(options.map((o) => o.id));
  });
});

describe.skipIf(!hasDb)("Kunden suchen sich aus, bei wem der Termin ist", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking, rescheduleBooking } = await import("./booking");
  const { BOOKING_DETAILS } = await import("./bookingEffects");
  const { teamTimes } = await import("./entry");
  const { handOver } = await import("./handover");
  const { confirmRequest, findRequest } = await import("./requests");
  const { choosesHost, getSlotsForEventType, getStartTimes, hostKey, loadEventTypeById, loadEventTypeOf, onlyAt } = await import("./slots");
  const { hostOptions, readWish, wishAfterMove, wishFor } = await import("./wish");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let anna: (typeof f.hosts)[number], ben: typeof anna, cem: typeof anna;
  /** Termine, die direkt im Kalender stehen */
  const calendars = new Map<string, { start: Date; end: Date }[]>();

  const team = async (data: Parameters<typeof f.eventType>[0] = {}) => (await loadEventTypeById((await f.eventType({ mode: "ROUND_ROBIN", hostChoice: true, ...data })).id))!;
  type Type = Awaited<ReturnType<typeof team>>;
  const keyOf = (et: Type, user: typeof anna) => hostKey(et.hosts.find((h) => h.userId === user.id)!);
  const customer = { name: "Kundin", email: "kundin@example.com", timeZone: "UTC", guests: [] as string[] };
  /** Bucht mit dem aktuellen Stand, wer als Nächstes dran ist */
  const book = async ({ id }: Type, start: Date, wished?: typeof anna) => {
    const et = (await loadEventTypeById(id))!;
    return createBooking(et, { ...customer, start }, wished ? readWish(et, keyOf(et, wished)) : {});
  };
  const load = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: BOOKING_DETAILS });
  const busy = (user: typeof anna, start: Date, minutes: number) => calendars.set(user.id, [{ start, end: new Date(start.getTime() + minutes * 60_000) }]);

  beforeAll(async () => {
    f = await createFixture("wunsch", 3);
    [anna, ben, cem] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben", "Cem"][i] } })));
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    calendars.clear();
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockImplementation(async (account: Account) => calendars.get(account.userId) ?? []);
    google.createGoogleEvent.mockImplementation(async () => ({ eventId: `evt-${++n}`, uid: `uid-${n}`, meetUrl: null }));
  });

  it("schickt zu jeder Zeit mit, bei wem welche Längen passen, ohne die Konten zu verraten", async () => {
    const et = await team({ durationMin: 30, moreDurations: [60], slotStepMin: 30 });
    busy(anna, inDays(5, "11:00"), 60);
    const times = await getStartTimes(et, inDays(5, "10:00"), inDays(5, "12:30"));
    expect(times.starts.map((min) => new Date(min * 60_000).toISOString().slice(11, 16))).toEqual(["10:00", "10:30", "11:00", "11:30", "12:00"]);
    expect(times.longer).toBe("11111");
    // Anna hat um halb elf nur noch eine halbe Stunde, von elf bis zwölf gar keine Zeit
    expect(times.hosts).toEqual({ [keyOf(et, anna)]: "21002", [keyOf(et, ben)]: "22222", [keyOf(et, cem)]: "22222" });
    for (const { id } of [anna, ben, cem]) expect(JSON.stringify(times)).not.toContain(id);
    expect(hostOptions(et).map((o) => o.name)).toEqual(["Anna", "Ben", "Cem"]);
  });

  it("bietet die Wahl nur an, wo sonst reihum jemand dran ist", async () => {
    const types = [await team({ hostChoice: false }), await team({ mode: "COLLECTIVE" }), await team({ mode: "SINGLE" }), await team({ seats: 5 })];
    for (const et of types) {
      expect(choosesHost(et)).toBe(false);
      expect(hostOptions(et)).toEqual([]);
      expect((await getStartTimes(et, inDays(5, "10:00"), inDays(5, "11:00"))).hosts).toBeUndefined();
      expect(() => readWish(et, keyOf(et, et.hosts[0].user))).toThrow("steht nicht mehr zur Wahl");
    }
    const et = await team();
    for (const key of ["unbekannt", ben.id]) expect(() => readWish(et, key)).toThrow("steht nicht mehr zur Wahl");
    expect(readWish(et, "")).toEqual({});
  });

  it("bucht bei der gewünschten Person, auch wenn sie nicht dran ist, und zählt das als ihren Termin", async () => {
    const et = await team();
    const first = await book(et, inDays(3, "09:00"));
    expect(first.hostWished).toBe(false);
    const wished = await book(et, inDays(3, "10:00"), f.hosts.find((h) => h.id === first.hostId));
    expect(wished).toMatchObject({ hostId: first.hostId, hostWished: true });
    // Danach sind erst die beiden anderen an der Reihe
    const others = [await book(et, inDays(3, "11:00")), await book(et, inDays(3, "12:00"))].map((b) => b.hostId);
    expect(new Set(others)).toEqual(new Set([anna.id, ben.id, cem.id].filter((id) => id !== first.hostId)));
  });

  it("weicht nicht auf jemand anderen aus, wenn die Person keine Zeit hat", async () => {
    const et = await team();
    busy(ben, inDays(3, "10:00"), 30);
    await expect(book(et, inDays(3, "10:00"), ben)).rejects.toThrow("nicht mehr frei");
    expect(await db.booking.count({ where: { organizationId: f.org.id } })).toBe(0);
    expect((await book(et, inDays(3, "10:00"), cem)).hostId).toBe(cem.id);
  });

  it("bleibt beim Verschieben bei der Person, bis der Kunde neu wählt", async () => {
    const et = await team();
    const booking = await book(et, inDays(3, "10:00"), cem);
    const moved = await rescheduleBooking(booking.manageToken, inDays(4, "10:00"));
    expect(moved).toMatchObject({ hostId: cem.id, hostWished: true });
    busy(cem, inDays(5, "10:00"), 30);
    await expect(rescheduleBooking(moved.manageToken, inDays(5, "10:00"))).rejects.toThrow("nicht mehr frei");
    const toAnna = await rescheduleBooking(moved.manageToken, inDays(5, "10:00"), { host: keyOf(et, anna) });
    expect(toAnna).toMatchObject({ hostId: anna.id, hostWished: true });
    busy(anna, inDays(6, "10:00"), 30);
    const toAnyone = await rescheduleBooking(toAnna.manageToken, inDays(6, "10:00"), { host: "" });
    expect(toAnyone.hostWished).toBe(false);
    expect(toAnyone.hostId).not.toBe(anna.id);
  });

  it("zeigt beim Verschieben nur Zeiten dieser Person, wenn es keine Wahl mehr gibt oder das Team verschiebt", async () => {
    const et = await team();
    const booking = await book(et, inDays(3, "10:00"), ben);
    const hostsOf = async (options?: { forTeam?: boolean }) => (await loadEventTypeOf(booking, options))!.hosts.map((h) => h.user.name);
    expect(await hostsOf()).toEqual(["Anna", "Ben", "Cem"]);
    expect(await hostsOf({ forTeam: true })).toEqual(["Ben"]);
    auth.mockResolvedValueOnce({ user: { id: anna.id } });
    expect((await teamTimes(f.org.slug, et.slug, "alle", booking))?.hosts.map((h) => h.user.name)).toEqual(["Ben"]);
    await db.eventType.update({ where: { id: et.id }, data: { hostChoice: false } });
    expect(await hostsOf()).toEqual(["Ben"]);
    expect(await rescheduleBooking(booking.manageToken, inDays(4, "10:00"), { host: "" })).toMatchObject({ hostId: ben.id, hostWished: true });
  });

  it("gilt auch für Anfragen, und die Zusage ändert nichts daran", async () => {
    const et = await team({ requiresConfirmation: true });
    const request = await book(et, inDays(3, "10:00"), ben);
    expect(request).toMatchObject({ status: "PENDING", hostId: ben.id, hostWished: true });
    const other = await rescheduleBooking(request.manageToken, inDays(3, "11:00"), { host: keyOf(et, cem) });
    expect(other).toMatchObject({ id: request.id, status: "PENDING", hostId: cem.id, hostWished: true });
    await confirmRequest((await findRequest({ id: request.id }))!);
    expect(await load(request.id)).toMatchObject({ status: "CONFIRMED", hostId: cem.id, hostWished: true });
  });

  it("endet mit der Übergabe an jemand anderen", async () => {
    const booking = await book(await team(), inDays(3, "10:00"), ben);
    await handOver(await load(booking.id), cem.id, { userId: anna.id, name: "Anna" });
    expect(await load(booking.id)).toMatchObject({ hostId: cem.id, hostWished: false });
  });

  it("bietet nach einer Übergabe auch die Vertretung an, ohne ihr Konto zu verraten", async () => {
    const et = await team({ hosts: { create: [anna, ben].map(({ id }) => ({ userId: id })) } });
    const booking = await book(et, inDays(3, "10:00"), ben);
    await handOver(await load(booking.id), cem.id, { userId: anna.id, name: "Anna" });
    const type = (await loadEventTypeOf(await load(booking.id)))!;
    expect(hostOptions(type)).toContainEqual({ id: "vertretung", name: "Cem" });
    const times = await getStartTimes(type, inDays(4, "10:00"), inDays(4, "10:30"));
    expect(times.hosts).toMatchObject({ vertretung: "11" });
    expect(JSON.stringify(times)).not.toContain(cem.id);
    expect(await rescheduleBooking(booking.manageToken, inDays(4, "10:00"), { host: "vertretung" })).toMatchObject({ hostId: cem.id, hostWished: true });
  });

  it("vergisst den Wunsch, wenn die Person solche Termine nicht mehr annimmt", async () => {
    const et = await team();
    const without = { ...et, hosts: et.hosts.filter((h) => h.userId !== ben.id) };
    expect(wishFor(without, ben.id)).toEqual({});
    expect(wishAfterMove(without, { hostId: ben.id, hostWished: true })).toEqual({});
    expect(wishAfterMove(et, { hostId: ben.id, hostWished: false })).toEqual({});
    expect(wishAfterMove(et, { hostId: ben.id, hostWished: true })).toEqual({ onlyHosts: [ben.id], hostWished: true });
  });

  it("rechnet eigene Zeiten des Meeting-Typs weiter in seiner Zeitzone, auch bei jemandem in einer anderen", async () => {
    const morning = Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((day) => [day, [{ start: "09:00", end: "10:00" }]]));
    await db.schedule.update({ where: { userId: ben.id }, data: { timeZone: "America/New_York" } });
    try {
      const et = await team({ hours: { enabled: true, beyond: false, weekly: morning }, slotStepMin: 30 });
      const free = async (type: Type) => (await getSlotsForEventType(type, inDays(5, "00:00"), inDays(6, "00:00"))).map((s) => s.start.toISOString().slice(11, 16));
      expect(await free(et)).toEqual(["09:00", "09:30"]);
      expect(await free(onlyAt(et, [ben.id]))).toEqual(["09:00", "09:30"]);
      expect(await book(et, inDays(5, "09:00"), ben)).toMatchObject({ hostId: ben.id });
    } finally {
      await db.schedule.update({ where: { userId: ben.id }, data: { timeZone: "UTC" } });
    }
  });
});
