import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Prisma } from "@prisma/client";
import { withoutAddress } from "./customerData";
import { teamTexts } from "@/lib/texts/team";

describe("withoutAddress", () => {
  it("entfernt Adresse und Namen davor, auch in verschachtelten Werten", () => {
    const value = { a: ["Ich nehme Petra von Hagen <petra@firma.de> mit", { b: "PETRA@firma.de." }], n: 3, leer: null };
    expect(withoutAddress(value, "petra@firma.de")).toEqual({ a: ["Ich […] mit", { b: "[…]." }], n: 3, leer: null });
  });
  it("lässt längere Adressen anderer Leute stehen", () => {
    const text = "anna-petra@firma.de, petra@firma.dev, petra@firma.de.at";
    expect(withoutAddress(text, "petra@firma.de")).toBe(text);
  });
  it("bleibt bei sehr langen Wörtern schnell", () => {
    const started = performance.now();
    withoutAddress("x".repeat(20_000), "petra@firma.de");
    expect(performance.now() - started).toBeLessThan(200);
  });
});

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Kundenverzeichnis", async () => {
  const { db } = await import("@/lib/db");
  const { listCustomers, findCustomer } = await import("./customers");
  const { countExpired, eraseCustomer, eraseExpired } = await import("./customerData");
  const { customerReport } = await import("./customerReport");
  const { createFixture, inDays } = await import("@/test/fixtures");

  let f: Awaited<ReturnType<typeof createFixture>>;
  let other: Awaited<ReturnType<typeof createFixture>>;
  let types: { mine: string; other: string };
  const erika = "erika@example.com";
  const konrad = "konrad@example.com";

  beforeAll(async () => {
    f = await createFixture("kunden", 2);
    other = await createFixture("kunden-fremd");
    types = { mine: (await f.eventType()).id, other: (await other.eventType({ title: "Fremder Termin" })).id };
  });
  afterAll(async () => {
    await f.remove();
    await other.remove();
  });
  beforeEach(async () => {
    const organizationId = { in: [f.org.id, other.org.id] };
    await db.booking.deleteMany({ where: { organizationId } });
    await db.negotiation.deleteMany({ where: { organizationId } });
    await db.job.deleteMany({ where: { organizationId } });
    await db.organization.updateMany({ where: { id: organizationId }, data: { retentionMonths: null, retentionSetAt: null } });
  });

  type Guest = { name: string; email: string };
  let minute = 0;
  const book = (day: number, booker: Guest, guests: Guest[] = [], more: Partial<Prisma.BookingUncheckedCreateInput> = {}) => {
    const startTime = new Date(inDays(day, "08:00").getTime() + ++minute * 60_000);
    return db.booking.create({
      data: {
        organizationId: f.org.id,
        eventTypeId: types.mine,
        hostId: f.hosts[0].id,
        startTime,
        endTime: new Date(startTime.getTime() + 30 * 60_000),
        createdAt: new Date(Date.now() + minute * 1000),
        attendees: { create: [{ ...booker, timeZone: "Europe/Berlin" }, ...guests.map((g) => ({ ...g, isGuest: true }))] },
        ...more,
      },
    });
  };
  const elsewhere = (day: number, booker: Guest) => book(day, booker, [], { organizationId: other.org.id, eventTypeId: types.other, hostId: other.hosts[0].id });
  const all = () => ({ organizationId: f.org.id });
  const person = (email: string) => ({ id: "-", name: "-", email, phoneKey: null, seriesId: null });

  it("führt jede Person einmal, die letzte Buchung zuerst", async () => {
    await book(-40, { name: "Erika Alt", email: erika });
    await book(-3, { name: "Konrad", email: konrad }, [{ name: "Gast", email: "gast@example.com" }]);
    const planned = await book(5, { name: "Erika Neu", email: erika });
    await book(9, { name: "Erika Neu", email: erika }, [], { status: "CANCELLED" });
    await elsewhere(-1, { name: "Fremde Person", email: "fremd@example.com" });
    const found = await listCustomers(all(), "", 10);
    expect(found.map((c) => [c.name, c.bookings])).toEqual([["Erika Neu", 2], ["Konrad", 1]]);
    expect(found[0].next).toEqual(planned.startTime);
    expect(found[0].last).not.toBeNull();
    expect(found[1].next).toBeNull();
    expect(await listCustomers(all(), "", 1)).toHaveLength(1);
  });

  it("findet über die Suche auch Gäste und nimmt Sonderzeichen wörtlich", async () => {
    await book(-3, { name: "Konrad", email: konrad }, [{ name: "Petra 100%", email: "petra@example.com" }]);
    const search = async (query: string) => (await listCustomers(all(), query, 10)).map((c) => c.email);
    expect(await search("petra")).toEqual(["petra@example.com"]);
    expect(await search("100%")).toEqual(["petra@example.com"]);
    expect(await search("%")).toEqual(["petra@example.com"]);
    expect(await search("_onrad")).toEqual([]);
    expect(await search("fremd")).toEqual([]);
  });

  it("erkennt auch ohne Adresse und Nummer an der Serie, dass es dieselbe Person ist", async () => {
    const entered = (day: number, name: string, seriesId: string | null, more = {}) => book(day, { name } as Guest, [], { seriesId, ...more });
    const first = await entered(-3, "Karla", "s1");
    const next = await entered(4, "Karla", "s1");
    await entered(11, "Karla", "s1");
    // Eine andere Serie, ein einzelner Termin und jemand im selben Kurs: Das können andere Leute sein
    await entered(5, "Karla", "s2");
    await entered(6, "Karla", null);
    await entered(7, "Klaus", "s1");
    const list = await listCustomers(all(), "", 10);
    expect(list.map((c) => [c.name, c.bookings])).toEqual([["Klaus", 1], ["Karla", 1], ["Karla", 1], ["Karla", 3]]);
    expect(list[3].next).toEqual(next.startTime);
    expect((await listCustomers(all(), "karl", 10)).map((c) => c.bookings)).toEqual([1, 1, 3]);
    const customer = (await findCustomer(all(), (await db.attendee.findFirstOrThrow({ where: { bookingId: first.id } })).id))!;
    expect(customer.bookings).toHaveLength(3);
    await expect(eraseCustomer(f.org.id, customer)).rejects.toThrow("2 Termine mit dieser Person stehen noch an.");
    await db.booking.updateMany({ where: { seriesId: "s1", organizationId: f.org.id }, data: { status: "CANCELLED" } });
    await eraseCustomer(f.org.id, customer);
    expect((await listCustomers(all(), "", 10)).map((c) => c.name)).toEqual(["Klaus", "Karla", "Karla"]);
  });

  it("zeigt Mitgliedern auf Wunsch nur die eigenen Kunden", async () => {
    const [owner, member] = f.hosts;
    const hers = await book(-3, { name: "Erika", email: erika }, [], { hostId: member.id });
    const his = await book(-2, { name: "Konrad", email: konrad }, [], { hostId: owner.id });
    await book(-1, { name: "Karla", email: "karla@example.com" }, [], { hostId: owner.id, coHostIds: [member.id] });
    const access = { organizationId: f.org.id, onlyHost: member.id };
    expect((await listCustomers(access, "", 10)).map((c) => c.name)).toEqual(["Karla", "Erika"]);
    const entry = async (bookingId: string) => (await db.attendee.findFirstOrThrow({ where: { bookingId } })).id;
    expect(await findCustomer(access, await entry(his.id))).toBeNull();
    expect((await findCustomer(access, await entry(hers.id)))?.bookings).toHaveLength(1);
    expect(await findCustomer({ organizationId: other.org.id }, await entry(hers.id))).toBeNull();
  });

  const chat = (customerEmail: string, more: Partial<Prisma.NegotiationUncheckedCreateInput> = {}) =>
    db.negotiation.create({
      data: {
        organizationId: f.org.id,
        eventTypeId: types.mine,
        customerName: "Erika",
        customerEmail,
        timeZone: "UTC",
        transcript: [{ role: "customer", text: "Geht es am Freitag?" }],
        ...more,
      },
    });

  it("löscht eine Person überall in der Organisation, sonst nirgends", async () => {
    const own = await book(-3, { name: "Erika", email: erika }, [{ name: "Gast", email: "gast@example.com" }], {
      notes: "Rückruf bitte", cancelReason: "krank", intakeAnswers: [{ question: "Telefon", answer: "030 1" }],
    });
    const invited = await book(-2, { name: "Konrad", email: konrad }, [{ name: "Erika", email: erika }], {
      notes: "Rückfragen an erika@example.com", intakeAnswers: [{ question: "Wer kommt mit?", answer: "erika@example.com" }],
    });
    const foreign = await elsewhere(-3, { name: "Erika", email: erika });
    const hers = await chat(erika);
    const his = await chat(konrad, {
      transcript: [{ role: "customer", text: 'Nimm "Erika" ERIKA@example.com mit' }],
      apiMessages: [
        { role: "user", content: "[Jetzt ist Montag.]\nNimm erika@example.com mit" },
        { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "geheim" }, { type: "text", text: "Gern, erika@example.com ist dabei." }] },
      ],
      participants: [{ name: "Erika", email: erika }, { name: "Karla", email: "karla@example.com" }],
    });
    const failed = { organizationId: f.org.id, kind: "mail", failedAt: new Date(), runAt: new Date() };
    await db.job.createMany({ data: [{ ...failed, payload: { to: erika } }, { ...failed, payload: { to: konrad } }] });

    await eraseCustomer(f.org.id, person(erika));

    expect(await db.booking.findUnique({ where: { id: own.id }, include: { attendees: true } })).toMatchObject({
      notes: null, cancelReason: null, intakeAnswers: null, attendees: [], anonymizedAt: expect.any(Date), status: "CONFIRMED",
    });
    expect(await db.booking.findUnique({ where: { id: invited.id }, include: { attendees: true } })).toMatchObject({
      notes: "Rückfragen an […]", intakeAnswers: [{ question: "Wer kommt mit?", answer: "[…]" }], anonymizedAt: null, attendees: [{ name: "Konrad" }],
    });
    expect(await db.attendee.count({ where: { bookingId: foreign.id } })).toBe(1);
    expect(await db.negotiation.findUnique({ where: { id: hers.id } })).toMatchObject({ customerName: "", customerEmail: "", transcript: [], status: "CLOSED" });
    expect(await db.negotiation.findUnique({ where: { id: his.id } })).toMatchObject({
      transcript: [{ role: "customer", text: 'Nimm "Erika" […] mit' }], participants: [{ name: "Karla", email: "karla@example.com" }], customerName: "Erika",
      apiMessages: [
        { role: "user", content: "[Jetzt ist Montag.]\nNimm […] mit" },
        { role: "assistant", content: [{ type: "text", text: "Gern, […] ist dabei." }] },
      ],
    });
    expect((await db.job.findMany({ where: { organizationId: f.org.id } })).map((j) => j.payload)).toEqual([{ to: konrad }]);
    expect((await listCustomers(all(), "", 10)).map((c) => c.email)).toEqual([konrad]);
  });

  it("löscht nicht, solange noch ein Termin ansteht", async () => {
    const planned = await book(3, { name: "Erika", email: erika });
    await expect(eraseCustomer(f.org.id, person(erika))).rejects.toThrow("Ein Termin mit dieser Person steht noch an");
    await db.booking.update({ where: { id: planned.id }, data: { status: "CANCELLED" } });
    await eraseCustomer(f.org.id, person(erika));
    expect(await db.attendee.count({ where: { bookingId: planned.id } })).toBe(0);
  });

  it("löscht nach der Aufbewahrungsfrist, mit einem Tag Bedenkzeit nach einer Änderung", async () => {
    const old = await book(-100, { name: "Erika", email: erika }, [], { notes: "alt" });
    const recent = await book(-60, { name: "Konrad", email: konrad });
    const untouched = await elsewhere(-400, { name: "Fremd", email: "fremd@example.com" });
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    const [oldChat, activeChat] = [await chat(erika, { bookingId: old.id }), await chat(erika)];
    await db.$executeRaw`UPDATE "Negotiation" SET "updatedAt" = ${daysAgo(101)} WHERE "id" = ${oldChat.id}`;
    const names = async () => (await db.attendee.findMany({ where: { bookingId: { in: [old.id, recent.id, untouched.id] } }, orderBy: { name: "asc" } })).map((a) => a.name);
    expect(await countExpired(f.org.id, 3)).toBe(1);

    await db.organization.update({ where: { id: f.org.id }, data: { retentionMonths: 3, retentionSetAt: daysAgo(0.9) } });
    await eraseExpired();
    expect(await names()).toEqual(["Erika", "Fremd", "Konrad"]);

    await db.organization.update({ where: { id: f.org.id }, data: { retentionSetAt: daysAgo(1.1) } });
    await eraseExpired();
    expect(await names()).toEqual(["Fremd", "Konrad"]);
    expect(await db.booking.findUnique({ where: { id: old.id } })).toMatchObject({ notes: null, anonymizedAt: expect.any(Date) });
    expect(await db.negotiation.findUnique({ where: { id: oldChat.id } })).toMatchObject({ customerEmail: "", transcript: [] });
    expect(await db.negotiation.findUnique({ where: { id: activeChat.id } })).toMatchObject({ customerEmail: erika });
    expect(await countExpired(f.org.id, 3)).toBe(0);
  });

  it("gibt Auskunft über eigene Angaben, nicht über die anderer Leute", async () => {
    await book(-3, { name: "Erika Muster", email: erika }, [{ name: "Gast", email: "gast@example.com" }], {
      notes: "Zeile eins\nZeile zwei", intakeAnswers: [{ question: "Telefon:", answer: "030 1" }], googleEventId: "ev1", zoomMeetingId: "z1",
    });
    await book(-2, { name: "Konrad", email: konrad }, [{ name: "Erika", email: erika }], { notes: "Geheimes von Konrad" });
    await chat(erika);
    await db.webhook.create({ data: { organizationId: f.org.id, url: "https://crm.example.com/haken", secret: "enc1:x" } });
    const report = await customerReport({ ...f.org, retentionMonths: 6, privacyUrl: "https://example.com/datenschutz" }, person(erika), "Europe/Berlin", teamTexts("DE"));
    for (const part of [
      "Gespeicherte Daten zu erika@example.com",
      "Name: Erika Muster, Erika",
      "Zeitzone: Europe/Berlin",
      "Nachricht: Zeile eins\n     Zeile zwei",
      "Telefon: 030 1",
      "Weitere Teilnehmer: Gast <gast@example.com>",
      "Eingeladen von: Konrad",
      "Kunde: Geht es am Freitag?",
      "Kalender der Gastgeber: Google",
      "Videokonferenz: Zoom",
      "KI-Assistent: Anthropic",
      "Eigene Systeme der Firma: crm.example.com",
      "6 Monate nach dem Termin",
      "https://example.com/datenschutz",
    ]) expect(report).toContain(part);
    expect(report).not.toContain("Geheimes von Konrad");
    expect(report).not.toContain(konrad);
  });
});
