import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { teamTexts } from "@/lib/texts/team";

const hasDb = !!process.env.DATABASE_URL;
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/google", () => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(async () => ({ eventId: "e", meetUrl: null })), cancelGoogleEvent: vi.fn(async () => {}) }));

describe.skipIf(!hasDb)("REST-API", async () => {
  const { db } = await import("@/lib/db");
  const { generateApiKey } = await import("@/lib/integrations/apiKeys");
  const list = await import("./bookings/route");
  const one = await import("./bookings/[id]/route");
  const types = await import("./event-types/route");
  const slots = await import("./slots/route");
  const confirm = await import("./bookings/[id]/confirm/route");
  const decline = await import("./bookings/[id]/decline/route");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let key = "";
  const req = (path: string, init: RequestInit = {}) =>
    new Request(`http://x/api/v1/${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "x-forwarded-for": "198.51.100.77" } });

  beforeAll(async () => {
    f = await createFixture("rest", 2);
    const generated = generateApiKey();
    key = generated.key;
    await db.apiKey.create({ data: { organizationId: f.org.id, name: "Test", prefix: generated.prefix, hash: generated.hash } });
  });
  afterAll(() => f.remove());

  it("zeigt und ändert mit fremdem oder falschem Schlüssel nichts", async () => {
    const other = await createFixture("fremd", 2);
    try {
      const et = await other.eventType();
      const add = (time: string, more: object) =>
        db.booking.create({ data: { organizationId: other.org.id, eventTypeId: et.id, hostId: other.hosts[0].id, startTime: inDays(9, time), endTime: inDays(9, "18:00"), attendees: { create: { name: "Kim", email: "kim@example.com" } }, ...more } });
      const [booking, request] = [await add("09:00", {}), await add("12:00", { status: "PENDING", approvalToken: `t-${other.org.slug}` })];
      const past = await add("08:00", { startTime: inDays(-2, "08:00"), endTime: inDays(-2, "08:30") });
      const reschedule = await import("./bookings/[id]/reschedule/route");
      const reassign = await import("./bookings/[id]/reassign/route");
      const candidates = await import("./bookings/[id]/candidates/route");
      const noShow = await import("./bookings/[id]/no-show/route");
      const start = inDays(9, "15:00").toISOString();
      const on = (id: string) => ({ params: Promise.resolve({ id }) });
      const post = (body: object = {}) => req("x", { method: "POST", body: JSON.stringify(body) });
      const before = await db.booking.findMany({ where: { organizationId: other.org.id }, orderBy: { id: "asc" } });
      const tryAll = async () => {
        const answers = await Promise.all([
          one.GET(req("x"), on(booking.id)),
          one.DELETE(req("x", { method: "DELETE" }), on(booking.id)),
          reschedule.POST(post({ start }), on(booking.id)),
          reassign.POST(post({ hostId: other.hosts[1].id }), on(booking.id)),
          candidates.GET(req("x"), on(booking.id)),
          noShow.POST(post(), on(past.id)),
          confirm.POST(post(), on(request.id)),
          decline.POST(post(), on(request.id)),
          slots.GET(req(`slots?eventTypeId=${et.id}&from=${start}&to=${inDays(10, "09:00").toISOString()}`), undefined),
          list.POST(post({ eventTypeId: et.id, start, name: "Kim", email: "kim@example.com" }), undefined),
        ]);
        return [...new Set(answers.map((answer) => answer.status))];
      };
      expect(await tryAll()).toEqual([404]);
      for (const answer of [await list.GET(req("bookings"), undefined), await types.GET(req("event-types"), undefined)]) expect(await answer.text()).not.toContain(et.id);
      const own = key;
      key = `${own}x`;
      expect(await tryAll()).toEqual([401]);
      key = own;
      expect(await db.booking.findMany({ where: { organizationId: other.org.id }, orderBy: { id: "asc" } })).toEqual(before);
    } finally {
      await other.remove();
    }
  });

  it("sagt bei einem abgelaufenen Schlüssel, woran es liegt", async () => {
    const old = generateApiKey();
    await db.apiKey.create({ data: { organizationId: f.org.id, name: "Alt", prefix: old.prefix, hash: old.hash, expiresAt: new Date(Date.now() - 1000) } });
    const own = key;
    key = old.key;
    const answer = await list.GET(req("bookings"), undefined);
    key = own;
    expect([answer.status, await answer.json()]).toEqual([401, { error: "Dieser API-Schlüssel ist abgelaufen" }]);
  });

  it("lässt mit einem Schlüssel zum Lesen alles abfragen, aber nichts ändern", async () => {
    const reader = generateApiKey();
    await db.apiKey.create({ data: { organizationId: f.org.id, name: "Auswertung", prefix: reader.prefix, hash: reader.hash, readOnly: true } });
    const et = await f.eventType();
    const { data: booking } = await (await list.POST(req("bookings", { method: "POST", body: JSON.stringify({ eventTypeId: et.id, start: inDays(8, "09:00").toISOString(), name: "Kim", email: "kim@example.com" }) }), undefined)).json();
    const all = () => db.booking.findMany({ where: { organizationId: f.org.id }, orderBy: { id: "asc" } });
    const before = await all();
    const own = key;
    key = reader.key;
    try {
      const { OPERATIONS } = await import("@/lib/integrations/apiDocs");
      const samples = { eventTypeId: et.id, hostId: f.hosts[1].id, day: inDays(9, "00:00").toISOString().slice(0, 10) };
      for (const { id, method, path, query, body, sample } of Object.values(OPERATIONS).flat()) {
        const route = await import(/* @vite-ignore */ `${process.cwd()}/src/app/api/v1${path.replace("{id}", "[id]")}/route.ts`);
        const values = sample?.(samples, teamTexts("DE")) as Record<string, string> | undefined;
        const url = query && values ? `x?${new URLSearchParams(values)}` : "x";
        const answer: Response = await route[method](req(url, { method, body: body && JSON.stringify(values) }), { params: Promise.resolve({ id: booking.id }) });
        expect(`${id} ${answer.status}`).toBe(`${id} ${method === "GET" ? 200 : 403}`);
      }
    } finally {
      key = own;
    }
    expect(await all()).toEqual(before);
    expect(before).toHaveLength(1);
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
  });

  it("blättert lückenlos durch Buchungen, auch bei gleicher Startzeit", async () => {
    const et = await f.eventType();
    const times = ["09:00", "10:00", "10:00", "10:00", "11:00"].map((time) => inDays(20, time));
    for (const startTime of times) {
      await db.booking.create({ data: { organizationId: f.org.id, eventTypeId: et.id, hostId: f.hosts[0].id, startTime, endTime: new Date(startTime.getTime() + 1_800_000) } });
    }
    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await list.GET(req(`bookings?limit=2${cursor ? `&cursor=${cursor}` : ""}`), undefined);
      const body: { data: { id: string }[]; nextCursor: string | null } = await res.json();
      ids.push(...body.data.map((b) => b.id));
      cursor = body.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toHaveLength(5);
    for (const odd of ["quatsch", "2027-01-01T00:00:00Z|a\0", "+275760-09-13T00:00:00Z|a", "2027-01-01T00:00:00Z"]) {
      expect((await list.GET(req(`bookings?cursor=${Buffer.from(odd).toString("base64url")}`), undefined)).status, odd).toBe(400);
    }
  });

  it("sagt im Namen der Organisation ab und nennt den Grund", async () => {
    const et = await f.eventType();
    const booking = await db.booking.create({
      data: {
        organizationId: f.org.id,
        eventTypeId: et.id,
        hostId: f.hosts[0].id,
        startTime: inDays(21, "09:00"),
        endTime: inDays(21, "09:30"),
        attendees: { create: { name: "Kim", email: "kim@example.com" } },
      },
    });
    const res = await one.DELETE(req(`bookings/${booking.id}?reason=Feiertag`, { method: "DELETE" }), { params: Promise.resolve({ id: booking.id }) });
    expect((await res.json()).data.status).toBe("CANCELLED");
    const texts = Object.fromEntries(mail.sendMail.mock.calls.map(([to, , text]) => [to, text]));
    expect(texts["kim@example.com"]).toContain("Grund: Feiertag");
    expect(texts[f.hosts[0].email!]).toContain(`${f.org.name} hat den Termin`);
  });

  it("nennt bei Gruppen Plätze und wer zusammengehört", async () => {
    const [group, single] = [await f.eventType({ seats: 3, showSeats: false }), await f.eventType()];
    const { data: all } = await (await types.GET(req("event-types"), undefined)).json();
    const seatsOf = (id: string) => all.find((t: { id: string }) => t.id === id).seats;
    expect([seatsOf(group.id), seatsOf(single.id)]).toEqual([3, 1]);

    const start = inDays(25, "09:00").toISOString();
    const book = async (eventTypeId: string, name: string) => {
      const res = await list.POST(req("bookings", { method: "POST", body: JSON.stringify({ eventTypeId, start, name, email: `${name}@example.com` }) }), undefined);
      return { status: res.status, booking: (await res.json()).data };
    };
    const offered = async (eventTypeId: string) => {
      const res = await slots.GET(req(`slots?eventTypeId=${eventTypeId}&from=${start}&to=${inDays(25, "09:30").toISOString()}`), undefined);
      return (await res.json()).data;
    };
    const end = inDays(25, "09:30").toISOString();
    expect(await offered(single.id)).toEqual([{ start, end }]);
    const [kim, alex] = [await book(group.id, "kim"), await book(group.id, "alex")];
    expect(kim.booking.groupId).toBeTruthy();
    expect(alex.booking.groupId).toBe(kim.booking.groupId);
    // Wie viel frei ist, erfährt die Schnittstelle immer, auch wenn die Buchungsseite es nicht zeigt
    expect(await offered(group.id)).toEqual([{ start, end, seatsLeft: 1 }]);
    expect((await book(group.id, "toni")).status).toBe(201);
    expect(await offered(group.id)).toEqual([]);
    expect((await book(group.id, "sascha")).status).toBe(409);
    // Der Kurs belegt den Gastgeber auch für andere Meeting-Typen
    expect(await offered(single.id)).toEqual([]);
    await db.booking.deleteMany({ where: { organizationId: f.org.id, groupId: { not: null } } });
    expect((await book(single.id, "kim")).booking.groupId).toBeNull();
  });

  it("beantwortet Anfragen", async () => {
    const et = await f.eventType({ requiresConfirmation: true });
    const { data: types_ } = await (await types.GET(req("event-types"), undefined)).json();
    expect(types_.find((t: { id: string }) => t.id === et.id)).toMatchObject({ requiresConfirmation: true });
    const request = async (time: string) => {
      const body = JSON.stringify({ eventTypeId: et.id, start: inDays(23, time).toISOString(), name: "Kim", email: "kim@example.com" });
      return (await (await list.POST(req("bookings", { method: "POST", body }), undefined)).json()).data;
    };
    const [first, second] = [await request("09:00"), await request("11:00")];
    expect(first).toMatchObject({ status: "PENDING", meetingUrl: null });
    const open = await (await list.GET(req("bookings?status=PENDING"), undefined)).json();
    expect(open.data.map((b: { id: string }) => b.id).sort()).toEqual([first.id, second.id].sort());

    const answer = (route: typeof confirm, id: string, body?: object) =>
      route.POST(req(`bookings/${id}`, { method: "POST", body: body && JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    expect((await (await answer(confirm, first.id)).json()).data.status).toBe("CONFIRMED");
    expect((await answer(confirm, first.id)).status).toBe(409);
    expect((await answer(decline, second.id, { reason: "x".repeat(501) })).status).toBe(400);
    expect((await (await answer(decline, second.id, { reason: "Betriebsferien" })).json()).data).toMatchObject({ status: "DECLINED", closedBy: "HOST", cancelReason: "Betriebsferien" });
    expect((await answer(decline, "gibt-es-nicht")).status).toBe(404);
  });

  it("bucht in der gewünschten Sprache", async () => {
    const et = await f.eventType({ language: "EN" });
    const { data } = await (await types.GET(req("event-types"), undefined)).json();
    expect(data.find((t: { id: string }) => t.id === et.id)).toMatchObject({ language: "en" });
    const book = async (time: string, language?: string) => {
      const body = JSON.stringify({ eventTypeId: et.id, start: inDays(24, time).toISOString(), name: "Alex", email: `alex-${time.slice(0, 2)}@example.com`, language });
      return (await (await list.POST(req("bookings", { method: "POST", body }), undefined)).json()).data?.language;
    };
    expect([await book("09:00"), await book("11:00", "de"), await book("13:00", "fr")]).toEqual(["en", "de", undefined]);
    const texts = Object.fromEntries(mail.sendMail.mock.calls.map(([to, , text]) => [to, text]));
    expect(texts["alex-09@example.com"]).toContain("Hello Alex,");
    expect(texts["alex-11@example.com"]).toContain("Guten Tag Alex,");
  });

  it("bucht mit einem Idempotency-Key auch bei Wiederholungen nur einmal", async () => {
    const et = await f.eventType();
    const body = { eventTypeId: et.id, start: inDays(6, "14:00").toISOString(), name: "Kim", email: "kim@example.com" };
    const book = async (idempotencyKey: string | null, more: object = {}) => {
      const request = req("bookings", { method: "POST", body: JSON.stringify({ ...body, ...more }) });
      if (idempotencyKey) request.headers.set("Idempotency-Key", idempotencyKey);
      const answer = await list.POST(request, undefined);
      return { status: answer.status, id: (await answer.json()).data?.id as string | undefined };
    };
    mail.sendMail.mockClear();
    // Auch zur selben Zeit, wenn das Programm nicht auf die erste Antwort wartet
    const [first, second] = await Promise.all([book("bestellung-1"), book("bestellung-1")]);
    expect(first).toEqual({ status: 201, id: expect.any(String) });
    expect(second).toEqual(first);
    // Im Entwurf des Standards steht die Kennung in Anführungszeichen
    expect(await book('"bestellung-1"')).toEqual(first);
    expect(mail.sendMail.mock.calls.filter(([to]) => to === "kim@example.com")).toHaveLength(1);

    // Ohne Kennung oder mit einer anderen ist die Zeit vergeben
    expect((await book(null)).status).toBe(409);
    expect((await book("bestellung-2")).status).toBe(409);
    expect((await book("x".repeat(256))).status).toBe(400);
    // Eine vergessene feste Kennung verhindert keine weiteren Termine
    const other = await book("bestellung-1", { start: inDays(6, "15:00").toISOString() });
    expect(other.status).toBe(201);
    expect(other.id).not.toBe(first.id);
    // Was abgesagt ist, entsteht nicht von selbst neu
    await one.DELETE(req("x", { method: "DELETE" }), { params: Promise.resolve({ id: first.id! }) });
    expect((await book("bestellung-1")).status).toBe(409);
  });

  it("nennt die wählbaren Längen, sucht und bucht danach", async () => {
    const et = await f.eventType({ moreDurations: [60], slotStepMin: 30, bookableFrom: "2027-01-01", bookableUntil: "2028-01-01" });
    const { data } = await (await types.GET(req("event-types"), undefined)).json();
    expect(data.find((t: { id: string }) => t.id === et.id)).toMatchObject({ durationMin: 30, durations: [30, 60], bookableFrom: "2027-01-01", bookableUntil: "2028-01-01" });
    const at = (time: string) => inDays(26, time).toISOString();
    const search = async (to: string, durationMin?: string) => {
      const query = new URLSearchParams({ eventTypeId: et.id, from: at("09:00"), to: at(to), ...(durationMin && { durationMin }) });
      const res = await slots.GET(req(`slots?${query}`), undefined);
      return { status: res.status, ...(await res.json()) };
    };
    expect((await search("10:00")).data).toEqual([{ start: at("09:00"), end: at("09:30") }, { start: at("09:30"), end: at("10:00") }]);
    expect((await search("10:00", "60")).data).toEqual([{ start: at("09:00"), end: at("10:00") }]);
    expect(await search("10:00", "45")).toMatchObject({ status: 400, error: expect.stringContaining("30, 60") });
    for (const wrong of ["0", "abc", "1e9", "30.5"]) expect((await search("10:00", wrong)).status, wrong).toBe(400);
    const book = (durationMin: number) => list.POST(req("bookings", { method: "POST", body: JSON.stringify({ eventTypeId: et.id, durationMin, start: at("09:00"), name: "Kim", email: "kim@example.com" }) }), undefined);
    expect((await book(45)).status).toBe(400);
    expect((await (await book(60)).json()).data).toMatchObject({ start: at("09:00"), end: at("10:00") });
    expect((await search("10:00")).data).toEqual([]);
  });

  it("sucht und bucht bei einer bestimmten Person, wenn sonst reihum jemand dran ist", async () => {
    const [anna, ben] = f.hosts.map((h) => h.id);
    const [et, single] = [await f.eventType({ mode: "ROUND_ROBIN", hostChoice: true }), await f.eventType()];
    const { data } = await (await types.GET(req("event-types"), undefined)).json();
    expect(data.find((t: { id: string }) => t.id === et.id).hostChoice).toBe(true);
    const at = (time: string) => inDays(27, time).toISOString();
    const search = async (eventTypeId: string, hostId?: string) => {
      const query = new URLSearchParams({ eventTypeId, from: at("09:00"), to: at("09:30"), ...(hostId && { hostId }) });
      const res = await slots.GET(req(`slots?${query}`), undefined);
      return { status: res.status, ...(await res.json()) };
    };
    const book = async (eventTypeId: string, hostId?: string) => {
      const res = await list.POST(req("bookings", { method: "POST", body: JSON.stringify({ eventTypeId, hostId, start: at("09:00"), name: "Kim", email: "kim@example.com" }) }), undefined);
      return { status: res.status, ...(await res.json()) };
    };
    expect(await book(et.id, ben)).toMatchObject({ status: 201, data: { hostId: ben, hostWished: true } });
    expect((await search(et.id, ben)).data).toEqual([]);
    expect((await search(et.id, anna)).data).toHaveLength(1);
    expect((await search(et.id)).data).toHaveLength(1);
    expect(await book(et.id, ben)).toMatchObject({ status: 409 });
    expect(await book(et.id)).toMatchObject({ status: 201, data: { hostId: anna, hostWished: false } });
    // Wo eine Person feststeht oder sie nicht dazugehört, gibt es nichts zu wählen
    for (const [type, host] of [[single.id, anna], [et.id, "fremd"]]) {
      expect(await search(type, host)).toMatchObject({ status: 400, error: expect.stringContaining("hostId") });
      expect(await book(type, host)).toMatchObject({ status: 400, error: expect.stringContaining("hostId") });
    }
  });

  it("zeigt gelöschte Meeting-Typen nicht mehr", async () => {
    const et = await f.eventType({ active: false, archivedAt: new Date() });
    const { data } = await (await types.GET(req("event-types"), undefined)).json();
    expect(data.length).toBeGreaterThan(0);
    expect(data.map((t: { id: string }) => t.id)).not.toContain(et.id);
  });

  it("nennt eigene Fragen und bucht mit den Antworten", async () => {
    const questions = [{ id: "tel", text: "Telefonnummer", kind: "phone", required: true }];
    const et = await f.eventType({ listed: false, intake: { enabled: true, mode: "form", questions } });
    const { data } = await (await types.GET(req("event-types"), undefined)).json();
    expect(data.find((t: { id: string }) => t.id === et.id)).toMatchObject({ listed: false, questions: [{ id: "tel", text: "Telefonnummer", kind: "phone", required: true }] });

    const post = (answers: unknown) =>
      list.POST(req("bookings", { method: "POST", body: JSON.stringify({ eventTypeId: et.id, start: inDays(22, "09:00").toISOString(), name: "Kim", email: "kim@example.com", answers }) }), undefined);
    for (const answers of [undefined, { tel: "keine" }, { telefon: "030 123456" }]) expect((await post(answers)).status).toBe(400);
    const res = await post({ tel: "030 123456" });
    expect(res.status).toBe(201);
    expect((await res.json()).data.intakeAnswers).toEqual([{ questionId: "tel", question: "Telefonnummer", answer: "030 123456" }]);
  });
});
