import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { csvRow } from "./csv";

const hasDb = !!process.env.DATABASE_URL;
const session = vi.hoisted(() => ({ requireManagerPage: vi.fn() }));
vi.mock("@/lib/session", () => session);

describe("CSV", () => {
  it("maskiert Trennzeichen und Formeln", () => {
    expect(csvRow(["a", 'Sagt "ja"; gerne', null, "Zeile 1\nZeile 2"])).toBe('"a";"Sagt ""ja""; gerne";"";"Zeile 1\nZeile 2"\r\n');
    for (const value of ["=1+1", "+49 30 123", "-1", "@SUM(A1)", "\t=1", " =1", "＝1"]) expect(csvRow([value])).toBe(`"'${value}"\r\n`);
  });
});

describe.skipIf(!hasDb)("Buchungen als Tabelle", async () => {
  const { db } = await import("@/lib/db");
  const { NextRequest } = await import("next/server");
  const { GET } = await import("@/app/dashboard/bookings/export/route");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let other: Awaited<ReturnType<typeof createFixture>>;
  const load = async (query = "") => {
    const res = await GET(new NextRequest(`http://localhost/dashboard/bookings/export${query}`));
    // text() entfernt die Kennung am Anfang der Datei, an der Excel die Umlaute erkennt
    const bytes = Buffer.from(await res.arrayBuffer());
    const [head, ...rows] = bytes.toString("utf8").slice(1).trimEnd().split("\r\n").map((line) => line.slice(1, -1).split('";"'));
    return { res, bytes, rows: rows.map((row) => Object.fromEntries(head.map((name, i) => [name, row[i]]))) };
  };

  beforeAll(async () => {
    f = await createFixture("export", 2);
    other = await createFixture("export-fremd");
    session.requireManagerPage.mockResolvedValue({ org: f.org, user: { ...f.hosts[0], timeZone: "Europe/Berlin" } });
    const et = await f.eventType({ title: "Beratung" });
    const foreign = await other.eventType();
    const base = (org: typeof f, eventTypeId: string, startTime: Date) => ({
      organizationId: org.org.id, eventTypeId, hostId: org.hosts[0].id, startTime, endTime: new Date(startTime.getTime() + 1_800_000),
    });
    const attendees = (name: string) => ({ create: [{ name, company: `${name} GmbH`, email: `${name.toLowerCase()}@example.com` }, { name: "Gast", email: "gast@example.com", isGuest: true }] });
    const answer = (question: string, value: string) => [{ questionId: "x", question, answer: value }];
    await db.booking.create({ data: { ...base(f, et.id, inDays(5, "23:30")), attendees: attendees("Kim"), intakeAnswers: answer("Thema?", "=HYPERLINK(1)"), coHostIds: [f.hosts[1].id] } });
    await db.booking.create({ data: { ...base(f, et.id, inDays(6, "10:00")), attendees: attendees("Lea"), status: "CANCELLED", cancelReason: "Krank" } });
    await db.booking.create({ data: { ...base(f, et.id, inDays(-6, "10:00")), attendees: attendees("Mo"), intakeAnswers: answer("Budget", "viel") } });
    await db.booking.create({ data: { ...base(other, foreign.id, inDays(5, "10:00")), attendees: attendees("Fremd") } });
  });
  afterAll(async () => {
    await f.remove();
    await other.remove();
  });

  it("liefert die Liste mit allen Angaben, aber nur aus der eigenen Organisation", async () => {
    const { res, bytes, rows } = await load();
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="buchungen-kommend-\d{4}-\d\d-\d\d\.csv"/);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(rows.map((r) => r.Kunde)).toEqual(["Kim", "Lea"]);
    // 23:30 Uhr UTC ist in Berlin schon der nächste Tag
    const date = inDays(6, "00:00").toISOString().slice(0, 10).split("-").reverse().join(".");
    expect(rows[0]).toMatchObject({ Datum: date, Firma: "Kim GmbH", Status: "gebucht", "Weitere Teilnehmer": "Gast <gast@example.com>", Gastgeber: "Gastgeber 1, Gastgeber 2", "Thema?": "'=HYPERLINK(1)" });
    expect(rows[0].Beginn).toMatch(/^0[01]:30$/);
    expect(rows[1]).toMatchObject({ Status: "abgesagt", "Grund der Absage": "Krank", "Thema?": "" });
    expect(rows[0]).not.toHaveProperty("Budget");
  });

  it("filtert wie die Liste", async () => {
    expect((await load("?zeit=vergangen")).rows).toMatchObject([{ Kunde: "Mo", Budget: "viel" }]);
    expect((await load("?suche=lea%20gmbh")).rows.map((r) => r.Kunde)).toEqual(["Lea"]);
    expect((await load("?suche=lea@")).rows.map((r) => r.Kunde)).toEqual(["Lea"]);
    expect((await load(`?host=${f.hosts[1].id}`)).rows.map((r) => r.Kunde)).toEqual(["Kim"]);
    expect((await load("?suche=%00nichts")).rows).toEqual([]);
  });

  it("begrenzt die Zahl der Downloads", async () => {
    const { RULES } = await import("@/lib/security/rateLimit");
    let status = 200;
    for (let i = 0; i <= RULES.export.limit && status === 200; i++) status = (await load("?suche=nichts")).res.status;
    expect(status).toBe(429);
  });
});
