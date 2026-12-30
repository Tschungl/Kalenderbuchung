import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebhookEvent } from "@/lib/integrations/webhooks";

const hasDb = !!process.env.DATABASE_URL;
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn(async () => {}) }));
const hook = vi.hoisted(() => ({ postToCustomer: vi.fn(async (..._args: string[]) => 200) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/security/outbound", async (orig) => ({ ...(await orig<typeof import("@/lib/security/outbound")>()), ...hook }));

/** Jede Antwort und jeder Webhook muss genau so aussehen, wie es in der Anleitung steht. */
describe.skipIf(!hasDb)("REST-API wie beschrieben", async () => {
  const { db } = await import("@/lib/db");
  const { generateApiKey } = await import("@/lib/integrations/apiKeys");
  const { newWebhookSecret, WEBHOOK_EVENTS } = await import("@/lib/integrations/webhooks");
  const { HOOKS, OPERATIONS } = await import("@/lib/integrations/apiDocs");
  const { createFixture, inDays } = await import("@/test/fixtures");
  const routes: Record<string, Record<string, (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>>> = {
    "/event-types": await import("./event-types/route"),
    "/slots": await import("./slots/route"),
    "/bookings": await import("./bookings/route"),
    "/bookings/{id}": await import("./bookings/[id]/route"),
    "/bookings/{id}/reschedule": await import("./bookings/[id]/reschedule/route"),
    "/bookings/{id}/no-show": await import("./bookings/[id]/no-show/route"),
    "/bookings/{id}/candidates": await import("./bookings/[id]/candidates/route"),
    "/bookings/{id}/reassign": await import("./bookings/[id]/reassign/route"),
    "/bookings/{id}/confirm": await import("./bookings/[id]/confirm/route"),
    "/bookings/{id}/decline": await import("./bookings/[id]/decline/route"),
  } as never;
  const operations = Object.values(OPERATIONS).flat();
  let f: Awaited<ReturnType<typeof createFixture>>;
  let key = "";
  let day = 40;
  const used = new Set<string>();

  beforeAll(async () => {
    f = await createFixture("form", 2);
    const generated = generateApiKey();
    key = generated.key;
    await db.apiKey.create({ data: { organizationId: f.org.id, name: "Test", prefix: generated.prefix, hash: generated.hash } });
    await db.webhook.create({ data: { organizationId: f.org.id, url: "https://example.com/hook", secret: newWebhookSecret(), events: [...WEBHOOK_EVENTS] } });
  });
  beforeEach(() => {
    google.createGoogleEvent.mockImplementation(async () => ({ eventId: `e-${Math.random()}`, meetUrl: "https://meet.google.com/abc" }));
    hook.postToCustomer.mockClear();
    day++;
  });
  afterAll(() => f.remove());

  /** Ruft eine Route auf und prüft Status und Antwort gegen die Beschreibung */
  async function call(operation: string, id = "", input: Record<string, unknown> = {}) {
    const op = operations.find((o) => o.id === operation)!;
    const query = op.query ? `?${new URLSearchParams(input as Record<string, string>)}` : "";
    const req = new Request(`http://x/api/v1${op.path.replace("{id}", id)}${query}`, { method: op.method, headers: { authorization: `Bearer ${key}`, "x-forwarded-for": "198.51.100.78" }, body: op.body && JSON.stringify(input) });
    const res = await routes[op.path][op.method](req, { params: Promise.resolve({ id }) });
    const body = await res.json();
    if (!res.ok) return { status: res.status, error: body.error as string, data: null };
    expect(res.status, operation).toBe(op.created ? 201 : 200);
    // Was nicht beschrieben ist, lässt `parse` weg. Dann unterscheiden sich die beiden.
    expect(op.answer.parse(body.data), operation).toEqual(body.data);
    expect(Object.keys(body)).toEqual(op.paged ? ["data", "nextCursor"] : ["data"]);
    used.add(operation);
    return { status: res.status, error: null, data: body.data };
  }

  /** Alle Webhooks seit dem letzten Aufruf, jeder geprüft */
  const seen = new Set<string>();
  function events() {
    const sent = hook.postToCustomer.mock.calls.map(([, body]) => JSON.parse(body) as { event: WebhookEvent; createdAt: string; data: Record<string, unknown> });
    hook.postToCustomer.mockClear();
    for (const { event, data } of sent) {
      expect(HOOKS[event].shape.parse(data), event).toEqual(data);
      seen.add(event);
    }
    return sent.map(({ event }) => event).sort();
  }

  const at = (time: string) => inDays(day, time).toISOString();
  const book = (eventTypeId: string, more: object = {}) => call("createBooking", "", { eventTypeId, start: at("09:00"), name: "Kim", email: "kim@example.com", ...more });

  it("bucht, verschiebt und sagt ab", async () => {
    const intake = { enabled: true, mode: "form", questions: [{ id: "tel", text: "Telefon", kind: "phone", required: true }] };
    const et = await f.eventType({ intake, moreDurations: [60], seats: 1 });
    await call("listEventTypes");
    expect((await call("listSlots", "", { eventTypeId: et.id, from: at("09:00"), to: at("10:00") })).data).toHaveLength(3);
    const { data: first } = await book(et.id, { answers: { tel: "030 123456" }, guests: ["ida@example.com"], notes: "Bis dann", company: "Muster GmbH" });
    expect(first.attendees).toMatchObject([{ company: "Muster GmbH" }, { company: null }]);
    expect(events()).toEqual(["booking.created"]);
    await call("getBooking", first.id);
    const { data: second } = await call("rescheduleBooking", first.id, { start: at("11:00") });
    expect(second.rescheduledFromId).toBe(first.id);
    expect(events()).toEqual(["booking.cancelled", "booking.created", "booking.rescheduled"]);
    await call("cancelBooking", second.id, { reason: "Krank" });
    expect(events()).toEqual(["booking.cancelled"]);
    expect((await call("listBookings", "", { limit: 1 })).data).toHaveLength(1);
  });

  it("zeigt bei Gruppen freie Plätze", async () => {
    const et = await f.eventType({ seats: 4 });
    await book(et.id);
    expect((await call("listSlots", "", { eventTypeId: et.id, from: at("09:00"), to: at("09:30") })).data).toEqual([{ start: at("09:00"), end: at("09:30"), seatsLeft: 3 }]);
  });

  it("beantwortet Anfragen", async () => {
    const et = await f.eventType({ requiresConfirmation: true });
    const [{ data: yes }, { data: no }] = [await book(et.id), await book(et.id, { start: at("12:00") })];
    expect(events()).toEqual(["booking.requested", "booking.requested"]);
    await call("confirmBooking", yes.id);
    await call("declineBooking", no.id, { reason: "Messe" });
    expect(events()).toEqual(["booking.created", "booking.declined"]);
  });

  it("übergibt einen Termin an jemand anderen", async () => {
    const [ben, clara] = f.hosts;
    const { data: booking } = await book((await f.eventType()).id);
    events();
    expect((await call("listCandidates", booking.id)).data).toEqual([expect.objectContaining({ id: clara.id, able: true, free: true, usual: false })]);
    expect(await call("reassignBooking", booking.id, {})).toMatchObject({ status: 400 });
    expect(await call("reassignBooking", booking.id, { hostId: "gibt-es-nicht" })).toMatchObject({ status: 409, error: "Wähle aus, wer den Termin übernimmt." });
    const { data: taken } = await call("reassignBooking", booking.id, { hostId: clara.id, note: "Danke dir" });
    expect(taken).toMatchObject({ id: booking.id, hostId: clara.id, start: booking.start, status: "CONFIRMED" });
    expect(events()).toEqual(["booking.reassigned"]);
    expect(await db.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ hostId: clara.id, coHostIds: [] });
    const texts = Object.fromEntries(mail.sendMail.mock.calls.map(([to, , text]) => [to, text]));
    expect(texts[clara.email!]).toContain("Danke dir");
    expect(texts[ben.email!]).toContain(f.org.name);
    expect(texts["kim@example.com"]).not.toContain("Danke dir");

    await call("cancelBooking", booking.id);
    for (const operation of ["listCandidates", "reassignBooking"]) {
      expect(await call(operation, booking.id, { hostId: ben.id }), operation).toMatchObject({ status: 409, error: "Dieser Termin wurde schon abgesagt oder verschoben." });
    }
  });

  it("vermerkt, wer nicht erschienen ist", async () => {
    const { data: booking } = await book((await f.eventType()).id);
    expect(await call("markNoShow", booking.id)).toMatchObject({ status: 409 });
    await db.booking.update({ where: { id: booking.id }, data: { startTime: inDays(-1, "09:00"), endTime: inDays(-1, "09:30") } });
    events();
    expect((await call("markNoShow", booking.id)).data.noShow).toBe(true);
    expect((await call("markNoShow", booking.id, { noShow: true })).data.noShow).toBe(true);
    expect((await call("markNoShow", booking.id, { noShow: false })).data.noShow).toBe(false);
    expect(await call("markNoShow", booking.id, { noShow: "nein" })).toMatchObject({ status: 400 });
    // Zweimal dasselbe löst nur ein Ereignis aus
    expect(events()).toEqual(["booking.no_show", "booking.no_show"]);
  });

  it("filtert nach Meeting-Typ, Person und E-Mail-Adresse", async () => {
    const [ben, clara] = f.hosts;
    const et = await f.eventType();
    const add = (time: string, email: string, more: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
      db.booking.create({ data: { organizationId: f.org.id, eventTypeId: et.id, hostId: ben.id, startTime: inDays(day, time), endTime: inDays(day, "18:00"), attendees: { create: { name: "x", email } }, ...more } });
    const [a, b, c] = [await add("09:00", "a@example.com"), await add("10:00", "b@example.com", { hostId: clara.id }), await add("11:00", "a@example.com", { coHostIds: [clara.id] })];
    const list = async (filter: object) => (await call("listBookings", "", { eventTypeId: et.id, ...filter })).data.map((x: { id: string }) => x.id);
    expect(await list({})).toEqual([a.id, b.id, c.id]);
    expect(await list({ hostId: clara.id })).toEqual([b.id, c.id]);
    expect(await list({ hostId: ben.id })).toEqual([a.id, c.id]);
    expect(await list({ email: "A@example.com " })).toEqual([a.id, c.id]);
    expect(await list({ email: "a@example.com", hostId: clara.id })).toEqual([c.id]);
    expect(await call("listBookings", "", { email: "keine" })).toMatchObject({ status: 400 });
  });

  it("hat dabei alles aufgerufen, was die Anleitung nennt", () => {
    expect([...used].sort()).toEqual(operations.map((op) => op.id).sort());
    // Die Freigabe für den KI-Assistenten prüft src/lib/negotiation/agent.test.ts
    expect([...seen].sort()).toEqual(WEBHOOK_EVENTS.filter((e) => e !== "negotiation.approval_requested").sort());
  });
});
