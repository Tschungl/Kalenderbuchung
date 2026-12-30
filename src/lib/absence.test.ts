import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "./calendarGrid";
import { teamTexts } from "@/lib/texts/team";

const t = teamTexts("DE");

const hasDb = !!process.env.DATABASE_URL;
type Account = { userId: string };
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const session = vi.hoisted(() => ({ requireMember: vi.fn() }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe.skipIf(!hasDb)("Urlaub und Krankheit", async () => {
  const { db } = await import("@/lib/db");
  const { absentPerson, blockDays, casesDuring, isBlocked, isBookable, mayBlock, plannedAbsences, releaseDays, settle } = await import("./absence");
  const { forgetBusy } = await import("./busyCache");
  const { appointmentsBetween } = await import("./week");
  const { endAbsence, saveAbsence, saveSchedule } = await import("@/app/dashboard/actions");
  const { ALWAYS, createFixture, inDays } = await import("@/test/fixtures");
  type Fixture = Awaited<ReturnType<typeof createFixture>>;
  let f: Fixture, other: Fixture;
  let anna: Fixture["hosts"][number], ben: typeof anna, cem: typeof anna, dana: typeof anna;
  let typeId: string;
  /** Was die Gastgeber direkt im Kalender stehen haben */
  const calendars = new Map<string, { start: Date; end: Date }[]>();
  const half = (from: Date) => ({ start: from, end: new Date(from.getTime() + 30 * 60_000) });
  const day = (n: number) => inDays(n, "12:00").toISOString().slice(0, 10);
  const days = (from: number, to = from) => ({ from: day(from), to: day(to) });

  const personOf = async (user: { id: string }) => (await absentPerson({ organizationId: f.org.id, userId: user.id, manager: false }, ""))!;
  const book = (startTime: Date, name = "Kundin", more: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
    db.booking.create({
      data: { organizationId: f.org.id, eventTypeId: typeId, hostId: anna.id, startTime, endTime: half(startTime).end, attendees: { create: { name, email: `${name.toLowerCase()}@example.com` } }, ...more },
    });
  const names = (list: { who: string }[]) => list.map((c) => c.who);
  const mailsTo = (address: string | null) => mail.sendMail.mock.calls.filter(([to]) => to === address).map(([, subject, text]) => `${subject}\n${text}`);

  beforeAll(async () => {
    [f, other] = await Promise.all([createFixture("abwesend", 4), createFixture("woanders", 1)]);
    [anna, ben, cem, dana] = await Promise.all(f.hosts.map((h, i) => db.user.update({ where: { id: h.id }, data: { name: ["Anna", "Ben", "Cem", "Dana"][i] } })));
    typeId = (await f.eventType()).id;
  });
  afterAll(() => Promise.all([f.remove(), other.remove()]));
  beforeEach(async () => {
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.schedule.updateMany({ where: { userId: { in: f.hosts.map((h) => h.id) } }, data: { weekly: ALWAYS, overrides: [], timeZone: "UTC" } });
    calendars.clear();
    for (const h of f.hosts) forgetBusy(h.id);
    vi.clearAllMocks();
    let n = 0;
    google.getGoogleBusy.mockImplementation(async (account: Account) => calendars.get(account.userId) ?? []);
    google.createGoogleEvent.mockImplementation(async () => ({ eventId: `neu-${++n}`, uid: `uid-${n}`, meetUrl: null }));
    session.requireMember.mockResolvedValue({ user: anna, org: f.org, membership: { role: "OWNER" }, memberships: [], loneHost: undefined });
  });

  it("zeigt alle kommenden Termine dieser Tage, Gruppen einmal und sonst nichts", async () => {
    const course = await f.eventType({ title: "Yoga", seats: 5 });
    await Promise.all([
      book(inDays(5, "10:00"), "Drin"),
      book(inDays(4, "23:45"), "Reicht hinein"),
      book(inDays(5, "23:45"), "Reicht hinaus"),
      book(inDays(5, "13:00"), "Mit dabei", { hostId: ben.id, coHostIds: [anna.id] }),
      book(inDays(5, "14:00"), "Angefragt", { status: "PENDING" }),
      ...["Eins", "Zwei", "Drei"].map((name) => book(inDays(5, "15:00"), name, { eventTypeId: course.id, groupId: "gruppe-abwesend" })),
      book(inDays(4, "10:00"), "Tag davor"),
      book(inDays(6, "00:00"), "Tag danach"),
      book(inDays(5, "11:00"), "Abgesagt", { status: "CANCELLED" }),
      book(inDays(5, "12:00"), "Bei Ben", { hostId: ben.id }),
      // Dieselbe Person in einer anderen Organisation: Das regelt sie dort.
      book(inDays(5, "16:00"), "Woanders", { organizationId: other.org.id }),
    ]);
    const { cases, total } = await casesDuring(f.org.id, await personOf(anna), days(5), t);
    expect(names(cases)).toEqual(["Reicht hinein", "Drin", "Mit dabei", "Angefragt", "3 von 5 Plätzen belegt", "Reicht hinaus"]);
    expect(total).toBe(6);
    const [, , shared, request, group] = cases;
    expect(shared).toMatchObject({ options: [], proposal: "", note: expect.stringContaining("mehrere Gastgeber") });
    expect(request).toMatchObject({ options: [], proposal: "", first: { label: "Anfrage beantworten", href: `/dashboard/bookings/${request.key}` } });
    expect(group).toMatchObject({ key: "gruppe-abwesend", title: "Yoga", href: "/dashboard/bookings/gruppe/gruppe-abwesend" });

    // Dieselbe Woche im Kalender des Dashboards
    const week = await appointmentsBetween({ organizationId: f.org.id }, anna.id, inDays(5, "00:00"), inDays(6, "00:00"), t);
    expect(week.map((a) => [a.name, a.state])).toEqual([["Reicht hinein", "fest"], ["Drin", "fest"], ["Mit dabei", "fest"], ["Angefragt", "angefragt"], ["Yoga", "fest"], ["Reicht hinaus", "fest"]]);
  });

  it("rechnet die Tage dort, wo die Person arbeitet", async () => {
    await db.schedule.update({ where: { userId: anna.id }, data: { timeZone: "Pacific/Auckland" } });
    await book(inDays(4, "12:30"), "Am Morgen danach");
    const at = async (n: number) => names((await casesDuring(f.org.id, await personOf(anna), days(n), t)).cases);
    expect([await at(4), await at(5)]).toEqual([[], ["Am Morgen danach"]]);
  });

  it("schlägt freie Kollegen vor und fragt jeden Kalender dafür nur einmal ab", async () => {
    // Zwei Termine in einem Monat, auch wenn der Test am Monatsende läuft
    const first = addDays(`${day(40).slice(0, 8)}10`, 0);
    const at = (time: string) => new Date(`${first}T${time}:00Z`);
    await db.eventTypeHost.createMany({ data: [{ eventTypeId: typeId, userId: dana.id }] });
    await db.schedule.update({ where: { userId: cem.id }, data: { weekly: {} } });
    calendars.set(ben.id, [half(at("10:15"))]);
    calendars.set(dana.id, [half(at("11:00"))]);
    await Promise.all([book(at("10:00"), "Eins"), book(at("11:00"), "Zwei"), book(at("12:00"), "Drei")]);
    const { cases } = await casesDuring(f.org.id, await personOf(anna), { from: first, to: first }, t);
    const nameOf = (id: string) => f.hosts.map((h, i) => [h.id, ["Anna", "Ben", "Cem", "Dana"][i]]).find(([own]) => own === id)?.[1];
    expect(cases.map((c) => nameOf(c.proposal))).toEqual(["Dana", "Ben", "Dana"]);
    expect(cases[0].options.map((o) => [o.name, o.able, o.free, o.usual])).toEqual([["Dana", true, true, true], ["Cem", true, false, false], ["Ben", false, false, false]]);
    expect(cases[0].options[1].note.de).toBe("Hat Zeit, aber außerhalb der eigenen Verfügbarkeit, macht solche Termine sonst nicht");
    // Nur wo die ganze Zeit belegt ist, wird nachgesehen, ob es der Termin selbst ist
    expect(google.getGoogleBusy.mock.calls.filter(([, , , , ignore]) => !ignore)).toHaveLength(3);
    expect(google.getGoogleBusy.mock.calls.filter(([, , , , ignore]) => ignore).map(([account]) => account.userId)).toEqual([dana.id]);
    await db.eventTypeHost.deleteMany({ where: { eventTypeId: typeId, userId: dana.id } });
  });

  it("übergibt und sagt ab, was geht, und nennt den Rest", async () => {
    const [toBen, taken, off, foreign] = await Promise.all([book(inDays(5, "10:00"), "Eins"), book(inDays(5, "11:00"), "Zwei"), book(inDays(5, "12:00"), "Drei"), book(inDays(5, "13:00"), "Vier", { hostId: cem.id })]);
    calendars.set(ben.id, [half(inDays(5, "11:00"))]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const by = { userId: anna.id, name: "Anna" };
    const outcome = await settle(f.org.id, anna, [{ key: toBen.id, to: ben.id }, { key: taken.id, to: ben.id }, { key: off.id, to: "absagen" }, { key: foreign.id, to: ben.id }, { key: "gibt-es-nicht", to: "absagen" }], {
      by, note: "Akte liegt bereit", reason: "Anna ist krank", timeZone: "UTC",
    });
    expect(outcome).toMatchObject({ handed: 1, cancelled: 1 });
    const gone = "Ein Termin wurde inzwischen geändert.";
    expect(outcome.failed.filter((text) => text.de === gone)).toHaveLength(2);
    expect(outcome.failed.filter((text) => text.de !== gone)).toEqual([{ de: expect.stringMatching(/11:00.*: Ben kann diesen Termin nicht übernehmen: Hat zu dieser Zeit schon etwas vor\./), en: expect.stringMatching(/11:00.*: Ben can’t take over this appointment: /) }]);
    const now = new Map((await db.booking.findMany({ where: { organizationId: f.org.id } })).map((b) => [b.id, b]));
    expect([toBen, taken, off, foreign].map((b) => [now.get(b.id)!.status, now.get(b.id)!.hostId])).toEqual([["CONFIRMED", ben.id], ["CONFIRMED", anna.id], ["CANCELLED", anna.id], ["CONFIRMED", cem.id]]);
    expect(mailsTo(ben.email)[0]).toContain("Akte liegt bereit");
    expect(mailsTo("drei@example.com")[0]).toContain("Anna ist krank");
    expect(mailsTo("eins@example.com")[0]).not.toContain("Akte liegt bereit");
  });

  it("sperrt die Tage für neue Buchungen und gibt sie wieder frei", async () => {
    const own = { date: day(5), intervals: [{ start: "10:00", end: "12:00" }] };
    const later = { date: day(20), intervals: [{ start: "10:00", end: "12:00" }] };
    await db.schedule.update({ where: { userId: anna.id }, data: { overrides: [{ date: day(-3), intervals: [] }, own, later] } });
    expect(isBlocked(await personOf(anna), days(4, 6))).toBe(false);
    await blockDays(await personOf(anna), days(4, 6));
    let person = await personOf(anna);
    expect(isBlocked(person, days(4, 6))).toBe(true);
    expect(isBlocked(person, days(4, 7))).toBe(false);
    expect(person.schedule!.overrides).toEqual([...[4, 5, 6].map((n) => ({ date: day(n), intervals: [] })), later]);
    await releaseDays(person, days(5, 30));
    person = await personOf(anna);
    expect(person.schedule!.overrides).toEqual([{ date: day(4), intervals: [] }, later]);
    // Sonst würde das Feld in der Datenbank beliebig groß
    await blockDays(person, days(10, 300));
    await expect(blockDays(await personOf(anna), days(301, 720))).rejects.toThrow("zu viele Tage");
  });

  it("zählt, wie viele Termine in eingetragenen Abwesenheiten noch offen sind", async () => {
    await Promise.all([
      db.schedule.update({ where: { userId: anna.id }, data: { overrides: [8, 9, 12].map((n) => ({ date: day(n), intervals: [] })) } }),
      db.schedule.update({ where: { userId: ben.id }, data: { overrides: [{ date: day(7), intervals: [] }, { date: day(8), intervals: [{ start: "10:00", end: "11:00" }] }] } }),
      book(inDays(8, "10:00")), book(inDays(9, "10:00")), book(inDays(9, "11:00"), "Mit dabei", { hostId: ben.id, coHostIds: [anna.id] }), book(inDays(10, "10:00")),
      ...["Eins", "Zwei"].map((name) => book(inDays(9, "15:00"), name, { groupId: "gruppe-zaehlen" })),
      book(inDays(7, "10:00"), "Abgesagt", { hostId: ben.id, status: "CANCELLED" }),
    ]);
    const list = (only?: string) => plannedAbsences(f.org.id, only).then((all) => all.map((a) => [a.person.name, a.days.from, a.days.to, a.open]));
    expect(await list()).toEqual([["Ben", day(7), day(7), 0], ["Anna", day(8), day(9), 4], ["Anna", day(12), day(12), 0]]);
    expect(await list(ben.id)).toEqual([["Ben", day(7), day(7), 0]]);
    // Dieselbe Zahl wie auf der Seite selbst
    expect((await casesDuring(f.org.id, await personOf(anna), days(8, 9), t)).total).toBe(4);
  });

  it("lässt nur regeln, wer darf", async () => {
    const as = (userId: string, manager: boolean, wanted: string) => absentPerson({ organizationId: f.org.id, userId, manager }, wanted);
    expect((await as(anna.id, true, ben.id))?.id).toBe(ben.id);
    expect((await as(ben.id, false, ben.id))?.id).toBe(ben.id);
    expect(await as(ben.id, false, anna.id)).toBeNull();
    expect(await as(anna.id, true, other.hosts[0].id)).toBeNull();

    // Die Verfügbarkeit gilt überall: Ist jemand noch in einer anderen Organisation, ändert sie nur die Person selbst
    expect(mayBlock((await as(anna.id, true, dana.id))!, anna.id)).toBe(true);
    await db.membership.create({ data: { userId: dana.id, organizationId: other.org.id } });
    const both = (await as(anna.id, true, dana.id))!;
    expect([mayBlock(both, anna.id), mayBlock(both, dana.id)]).toEqual([false, true]);
    const send = (action: typeof saveAbsence, fields: Record<string, string>) => {
      const data = new FormData();
      for (const [name, value] of Object.entries({ person: dana.id, von: day(5), bis: day(5), sperren: "on", ...fields })) data.append(name, value);
      return action(null, data);
    };
    expect(await send(saveAbsence, {})).toMatchObject({ ok: false, message: expect.stringContaining("nur die Person selbst") });
    expect(await send(endAbsence, {})).toMatchObject({ ok: false });
    expect(await send(saveAbsence, { person: ben.id })).toMatchObject({ ok: true, message: "Neue Buchungen sind gesperrt." });
    expect(await send(saveAbsence, { person: ben.id, von: day(-9), bis: day(-8) })).toMatchObject({ ok: false, message: expect.stringContaining("Zeitraum") });
    expect(await send(saveAbsence, { person: ben.id, sperren: "" })).toMatchObject({ ok: false, message: expect.stringContaining("Wähle aus") });
    expect(isBookable(await personOf(ben))).toBe(true);
    await db.membership.deleteMany({ where: { userId: dana.id, organizationId: other.org.id } });
  });

  it("überschreibt mit einem alten Fenster keine Abwesenheit, die jemand anderes eingetragen hat", async () => {
    session.requireMember.mockResolvedValue({ user: ben, org: f.org, membership: { role: "MEMBER" } });
    const save = async (version: string) => {
      const data = new FormData();
      for (const [name, value] of Object.entries({ timeZone: "UTC", weekly: JSON.stringify(ALWAYS), exceptions: "[]", version })) data.append(name, value);
      return saveSchedule(null, data);
    };
    const version = async () => (await db.schedule.findUniqueOrThrow({ where: { userId: ben.id } })).updatedAt.toISOString();
    const opened = await version();
    await blockDays(await personOf(ben), days(5));
    expect(await save(opened)).toMatchObject({ ok: false, message: expect.stringContaining("an anderer Stelle geändert") });
    expect(isBlocked(await personOf(ben), days(5))).toBe(true);
    expect(await save(await version())).toMatchObject({ ok: true });
    expect(isBlocked(await personOf(ben), days(5))).toBe(false);
  });
});
