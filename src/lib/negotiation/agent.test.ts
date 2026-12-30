import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ApprovalShape } from "@/lib/integrations/apiShapes";
import { errorTexts } from "@/lib/texts/errors";
import { calendarAccount } from "@/test/fixtures";
import { teamTexts } from "@/lib/texts/team";

/**
 * Integrationstest des Agenten mit echter Datenbank und geskripteten
 * Claude-Antworten. Prüft vor allem, dass die Werkzeuge serverseitig
 * gegen die Regeln validieren.
 */
const hasDb = !!process.env.DATABASE_URL;
const create = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = { messages: { create } };
  },
}));
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "evt_1", meetUrl: "https://meet.example/abc" })),
  cancelGoogleEvent: vi.fn(async () => undefined),
}));
vi.mock("@/lib/mail", async (orig) => ({
  ...(await orig<typeof import("@/lib/mail")>()),
  sendMail: vi.fn(async () => undefined),
}));

function nextMondayBerlin(): string {
  const d = new Date(Date.now() + 7 * 86400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const toolUse = (id: string, name: string, input: unknown) => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id, name, input }],
});
const text = (t: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });

describe.skipIf(!hasDb)("KI-Verhandlung", async () => {
  const { db } = await import("@/lib/db");
  const { runNegotiationTurn } = await import("./agent");
  const suffix = Date.now().toString(36);
  const monday = nextMondayBerlin();
  // Winter-/Sommerzeit egal: wir lesen die Slots aus dem Werkzeugergebnis
  let orgId = "";
  let userId = "";
  let negId = "";

  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = "test";
    const user = await db.user.create({
      data: {
        name: "Gastgeber",
        email: `host-${suffix}@example.com`,
        schedule: { create: { timeZone: "Europe/Berlin", weekly: { "1": [{ start: "09:00", end: "17:00" }] } } },
        accounts: { create: calendarAccount(suffix) },
      },
    });
    userId = user.id;
    const org = await db.organization.create({ data: { name: "Test", slug: `neg-${suffix}` } });
    orgId = org.id;
    const et = await db.eventType.create({
      data: {
        organizationId: org.id,
        slug: "beratung",
        title: "Beratung",
        durationMin: 60,
        slotStepMin: 60,
        minNoticeMin: 0,
        negotiation: { enabled: true, extendedStart: "08:00", extendedEnd: "19:00", approval: "outside" },
        hosts: { create: { userId: user.id } },
      },
    });
    const neg = await db.negotiation.create({
      data: { organizationId: org.id, eventTypeId: et.id, customerName: "Kim", customerEmail: `kim-${suffix}@example.com`, timeZone: "Europe/Berlin" },
    });
    negId = neg.id;
  });

  afterAll(async () => {
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.booking.deleteMany({ where: { hostId: userId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  });

  const lastResult = (messages: { content: { content: string }[] }[]) => JSON.parse(messages.at(-1)!.content[0].content);

  it("schlägt nur freie Zeiten vor", async () => {
    let checked: unknown;
    let shown: unknown;
    create
      .mockResolvedValueOnce(toolUse("t1", "check_availability", { from_date: monday, to_date: monday }))
      .mockImplementationOnce(async ({ messages }) => {
        checked = lastResult(messages);
        return toolUse("t2", "propose_times", { starts: [`${monday} 09:00`, `${monday} 03:00`, "irgendwann"] });
      })
      .mockImplementationOnce(async ({ messages }) => {
        shown = lastResult(messages);
        return text("Wie wäre es hiermit?");
      });

    const res = await runNegotiationTurn(negId, "Montag abends?");
    // Montags 9 bis 17 Uhr, mit Freigabe von 8 bis 19 Uhr
    const regular = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"];
    expect(checked).toEqual({ days: [{ date: monday, weekday: "Montag", approval: ["08:00", "17:00", "18:00"], regular }] });
    expect(shown).toMatchObject({ shown: 1, rejected: [`${monday} 03:00`, "irgendwann"] });
    const last = res.transcript.at(-1)!;
    expect(last.text).toBe("Wie wäre es hiermit?");
    expect(last.proposals).toEqual([{ start: expect.stringMatching(/Z$/), label: expect.stringMatching(/^Mo.*09:00$/) }]);
  });

  it("lässt alles bisher Gesagte unverändert, damit die Gedanken aus früheren Runden gültig bleiben", async () => {
    const requests: { system: string; tools: unknown; messages: unknown[] }[] = [];
    const record = (answer: unknown) => async (request: { system: string; tools: unknown; messages: unknown[] }) => {
      requests.push(structuredClone({ system: request.system, tools: request.tools, messages: request.messages }));
      return answer;
    };
    create
      .mockImplementationOnce(record(toolUse("t3", "check_availability", { from_date: monday, to_date: monday })))
      .mockImplementationOnce(record(text("Montag ist noch frei.")))
      .mockImplementationOnce(record(text("Gern.")));
    await runNegotiationTurn(negId, "Und vormittags?");
    vi.useFakeTimers({ now: Date.now() + 2 * 3600_000, toFake: ["Date"] });
    await runNegotiationTurn(negId, "Danke").finally(() => vi.useRealTimers());
    for (const [i, next] of requests.slice(1).entries()) {
      const before = requests[i];
      expect(next.system).toBe(before.system);
      expect(next.tools).toEqual(before.tools);
      expect(next.messages.slice(0, before.messages.length)).toEqual(before.messages);
    }
    const [name, time] = [requests[0].messages[0], requests[2].messages.at(-1)] as { content: string }[];
    expect(name.content).toMatch(/^\[Der Kunde heißt Kim\. Jetzt ist \S+, .+\]\nMontag abends\?$/);
    expect(time.content).toMatch(/^\[Jetzt ist [^\]]+\]\nDanke$/);
  });

  it("führt aus einer abgebrochenen Antwort nichts aus und versucht es noch einmal", async () => {
    const broken = { stop_reason: "schema_enforcement_failed", content: [{ type: "text", text: "Ich buche" }, { type: "tool_use", id: "t4", name: "book_time", input: { start: `${monday} 09:00` } }] };
    create.mockClear();
    create.mockResolvedValueOnce(broken).mockResolvedValueOnce(text("Welche Zeit passt dir?"));
    expect((await runNegotiationTurn(negId, "Hm")).transcript.at(-1)?.text).toBe("Welche Zeit passt dir?");
    create.mockResolvedValueOnce(broken).mockResolvedValueOnce({ stop_reason: "end_turn", content: [] });
    const { transcript, status } = await runNegotiationTurn(negId, "Hm hm");
    expect(create).toHaveBeenCalledTimes(4);
    expect(status).toBe("OPEN");
    expect(transcript.at(-1)?.text).toContain("noch einmal");
    const { apiMessages } = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    expect(JSON.stringify(apiMessages)).not.toContain("t4");
    expect((apiMessages as { role: string }[]).at(-1)?.role).toBe("assistant");
  });

  it("fragt, bucht und bittet nur bei der Person, die sich der Kunde ausgesucht hat", async () => {
    const { eventTypeId } = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    const { sendMail } = await import("@/lib/mail");
    const other = await db.user.create({
      data: { name: "Kollegin", email: `kollegin-${suffix}@example.com`, schedule: { create: { timeZone: "Europe/Berlin", weekly: { "1": [{ start: "12:00", end: "14:00" }] } } }, accounts: { create: calendarAccount(`kollegin-${suffix}`) } },
    });
    await db.eventTypeHost.create({ data: { eventTypeId, userId: other.id } });
    await db.eventType.update({ where: { id: eventTypeId }, data: { mode: "ROUND_ROBIN", hostChoice: true } });
    const talk = () => db.negotiation.create({ data: { organizationId: orgId, eventTypeId, customerName: "Uli", customerEmail: `uli-${suffix}@example.com`, timeZone: "Europe/Berlin", wishedHostId: other.id } });
    try {
      let [system, checked, refused] = ["", null as unknown, null as unknown];
      create
        .mockImplementationOnce(async (request) => {
          system = request.system;
          return toolUse("w1", "check_availability", { from_date: monday, to_date: monday });
        })
        .mockImplementationOnce(async ({ messages }) => {
          checked = lastResult(messages);
          return toolUse("w2", "book_time", { start: `${monday} 10:00` });
        })
        .mockImplementationOnce(async ({ messages }) => {
          refused = lastResult(messages);
          return toolUse("w3", "book_time", { start: `${monday} 13:00` });
        })
        .mockResolvedValueOnce(text("Gebucht."));
      const first = await runNegotiationTurn((await talk()).id, "Bitte bei deiner Kollegin");
      expect(system).toContain("Kollegin");
      expect(system).not.toContain("Gastgeber: Gastgeber");
      expect(checked).toMatchObject({ days: [{ regular: ["12:00", "13:00"] }] });
      expect(refused).toHaveProperty("error");
      expect(first.booked).toBeDefined();
      expect(await db.booking.findUniqueOrThrow({ where: { id: first.booked!.id } })).toMatchObject({ hostId: other.id, hostWished: true });

      vi.mocked(sendMail).mockClear();
      const { id } = await talk();
      create.mockResolvedValueOnce(toolUse("w4", "request_host_approval", { starts: [`${monday} 18:00`], reason: "Geht nur abends" })).mockResolvedValueOnce(text("Ich habe gefragt."));
      expect((await runNegotiationTurn(id, "Abends?")).status).toBe("AWAITING_APPROVAL");
      const asked = vi.mocked(sendMail).mock.calls.map(([to]) => to);
      expect(asked).toEqual([other.email]);
      const { approvalToken } = await db.negotiation.findUniqueOrThrow({ where: { id } });
      const { decideApproval } = await import("./approval");
      await decideApproval(approvalToken!, true);
      const { bookingId } = await db.negotiation.findUniqueOrThrow({ where: { id } });
      expect(await db.booking.findUniqueOrThrow({ where: { id: bookingId! } })).toMatchObject({ hostId: other.id, hostWished: true });
    } finally {
      await db.booking.deleteMany({ where: { organizationId: orgId } });
      await db.user.delete({ where: { id: other.id } });
      await db.eventType.update({ where: { id: eventTypeId }, data: { mode: "SINGLE", hostChoice: false } });
    }
  });

  it("spricht mit Kunden, die Englisch lesen, englisch", async () => {
    const neg = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    const { id } = await db.negotiation.create({
      data: { organizationId: orgId, eventTypeId: neg.eventTypeId, customerName: "Alex", customerEmail: `alex-${suffix}@example.com`, timeZone: "Europe/London", language: "EN" },
    });
    let system = "";
    create
      .mockImplementationOnce(async (request) => {
        system = request.system;
        return toolUse("e1", "propose_times", { starts: [`${monday} 09:00`] });
      })
      .mockResolvedValueOnce({ stop_reason: "end_turn", content: [] })
      .mockResolvedValueOnce({ stop_reason: "end_turn", content: [] });
    const last = (await runNegotiationTurn(id, "Monday?")).transcript.at(-1)!;
    expect(system).toContain("Schreib Englisch");
    // Datum mit Monatsnamen: „14/01“ lesen Kunden aus den USA anders herum
    expect(last.proposals?.[0].label).toMatch(/^Mon,? \d+ [A-Z][a-z]+,? 0?\d:00$/);
    expect(last.text).toBe("Sorry, that didn’t work just now. Would you like to try again?");
    create.mockRejectedValueOnce(new Error("überlastet"));
    const error = await runNegotiationTurn(id, "Hello?").catch((e) => e);
    expect(error.text(errorTexts("EN"))).toContain("can’t be reached");
  });

  it("lässt Kunden im Gespräch die Dauer ändern, ohne den Anfang des Gesprächs zu verändern", async () => {
    const et = await db.eventType.create({
      data: {
        organizationId: orgId, slug: "wahl", title: "Wahl", durationMin: 30, moreDurations: [60, 120], slotStepMin: 60, minNoticeMin: 0,
        bookableFrom: monday, bookableUntil: monday, negotiation: { enabled: true, extendedStart: "09:00", extendedEnd: "17:00", approval: "outside" }, hosts: { create: { userId } },
      },
    });
    const { id } = await db.negotiation.create({
      data: { organizationId: orgId, eventTypeId: et.id, customerName: "Kim", customerEmail: `wahl-${suffix}@example.com`, timeZone: "Europe/Berlin", durationMin: 60 },
    });
    type Sent = { system: string; tools: { name: string }[]; messages: { content: string }[] };
    const requests: Sent[] = [];
    const results: unknown[] = [];
    const answer = (reply: unknown, result = false) => async (request: Sent & Parameters<typeof lastResult>[0]) => {
      requests.push(structuredClone({ system: request.system, tools: request.tools, messages: request.messages }));
      if (result) results.push(lastResult(request.messages as never));
      return reply;
    };
    create
      .mockImplementationOnce(answer(toolUse("d1", "set_duration", { minutes: 45 })))
      .mockImplementationOnce(answer(toolUse("d2", "set_duration", { minutes: 120 }), true))
      .mockImplementationOnce(answer(toolUse("d3", "check_availability", { from_date: monday, to_date: monday }), true))
      .mockImplementationOnce(answer(text("Zwei Stunden gehen um neun."), true))
      .mockImplementationOnce(answer(toolUse("d4", "book_time", { start: `${monday} 13:00` })))
      .mockImplementationOnce(answer(text("Ist gebucht."), true));
    await runNegotiationTurn(id, "Können wir auch zwei Stunden machen?");
    expect(results.slice(0, 2)).toEqual([{ error: "Möglich sind nur 30, 60 oder 120 Minuten." }, { minutes: 120 }]);
    // Zwei Stunden passen nur bis 15 Uhr
    expect(results[2]).toMatchObject({ days: [{ date: monday, regular: ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00"] }] });
    const { booked } = await runNegotiationTurn(id, "Dann um 13 Uhr.");
    expect(booked).toBeTruthy();
    const { bookingId } = await db.negotiation.findUniqueOrThrow({ where: { id } });
    const booking = await db.booking.findUniqueOrThrow({ where: { id: bookingId! } });
    expect(booking.endTime.getTime() - booking.startTime.getTime()).toBe(120 * 60_000);

    const [first, later] = [requests[0], requests[4]];
    expect(first.system).toContain("30, 60 oder 120 Minuten");
    expect(first.system).toMatch(/Termine gibt es nur vom \d+\. \S+ \d{4} bis zum/);
    expect(first.tools.map((t) => t.name)).toContain("set_duration");
    expect([later.system, later.tools]).toEqual([first.system, first.tools]);
    expect(first.messages[0].content).toContain("Der Termin soll 60 Minuten dauern.");
    expect(later.messages.at(-1)!.content).toContain("Der Termin soll 120 Minuten dauern.");
    expect(later.messages[0]).toEqual(first.messages[0]);
    await db.booking.delete({ where: { id: booking.id } });
  });

  it("beantwortet immer nur eine Nachricht auf einmal", async () => {
    create.mockClear();
    let release = () => {};
    create.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(text("Gern.")))));
    const first = runNegotiationTurn(negId, "Geht auch Dienstag?");
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await expect(runNegotiationTurn(negId, "Hallo?")).rejects.toMatchObject({ status: 409 });
    release();
    const { transcript } = await first;
    expect(transcript.at(-1)?.text).toBe("Gern.");
    expect(transcript.some((e) => e.text === "Hallo?")).toBe(false);
    // Auch nach einem Ausfall geht es weiter
    create.mockRejectedValueOnce(new Error("überlastet"));
    await expect(runNegotiationTurn(negId, "Noch da?")).rejects.toThrow("gerade nicht erreichbar");
    expect((await db.negotiation.findUniqueOrThrow({ where: { id: negId } })).busyUntil).toBeNull();
  });

  it("bucht keine Freigabe-Zeit direkt, sondern fragt den Gastgeber", async () => {
    const hook = await db.webhook.create({ data: { organizationId: orgId, url: "https://hook.example/", secret: "s", events: ["negotiation.approval_requested"] } });
    const start = `${monday} 18:00`;
    let bookResult = "";
    create
      .mockResolvedValueOnce(toolUse("t5", "book_time", { start }))
      .mockImplementationOnce(async ({ messages }) => {
        bookResult = messages.at(-1).content[0].content;
        return toolUse("t6", "request_host_approval", { starts: [start], reason: "Nur abends Zeit" });
      })
      .mockRejectedValueOnce(new Error("Ausfall nach der Anfrage"));

    const res = await runNegotiationTurn(negId, "Dann die Abendzeit bitte.");
    expect(bookResult).toContain("Zustimmung");
    expect(res.status).toBe("AWAITING_APPROVAL");
    expect(res.transcript.at(-1)?.text).toContain("fragen beim Gastgeber nach"); // trotz Ausfall die richtige Auskunft
    expect(await db.booking.count({ where: { hostId: userId } })).toBe(0);
    // So steht es in der Anleitung zur Schnittstelle
    const { payload } = await db.job.findFirstOrThrow({ where: { organizationId: orgId, kind: "webhook" } });
    const { data } = payload as { data: unknown };
    expect(ApprovalShape.parse(data)).toEqual(data);
    expect(data).toMatchObject({ reason: "Nur abends Zeit", customer: { name: "Kim" } });
    await db.webhook.delete({ where: { id: hook.id } });
    await db.job.deleteMany({ where: { organizationId: orgId, kind: "webhook" } });
  });

  it("Freigabe durch den Gastgeber bucht den Termin", async () => {
    const { decideApproval } = await import("./approval");
    const neg = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    // Zwei Gastgeber klicken gleichzeitig: genau eine Entscheidung zählt, der Kunde bekommt keine Absage
    const results = await Promise.all([decideApproval(neg.approvalToken!, true), decideApproval(neg.approvalToken!, true)]);
    expect(results.sort()).toEqual(["erledigt", "gebucht"]);
    const after = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    expect(after.status).toBe("BOOKED");
    expect(await db.booking.count({ where: { hostId: userId, status: "CONFIRMED" } })).toBe(1);
    const { readActivity } = await import("@/lib/activity");
    const entries = await readActivity({ bookingId: after.bookingId }, 10, "UTC", teamTexts("DE"));
    expect(entries).toMatchObject([{ who: "Jemand mit dem Link aus der E-Mail", text: expect.stringMatching(/^hat die Ausnahmezeit am .+ freigegeben$/) }]);
  });

  it("lehnt eine Ausnahmezeit ab und hält fest, wer es war", async () => {
    const { decideApproval } = await import("./approval");
    const { readActivity } = await import("@/lib/activity");
    const { sendMail } = await import("@/lib/mail");
    const { eventTypeId } = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    const approvalToken = `nein-${suffix}`;
    const customer = { customerName: "Kim", customerEmail: `kim3-${suffix}@example.com`, timeZone: "Europe/Berlin" };
    await db.negotiation.create({ data: { organizationId: orgId, eventTypeId, ...customer, status: "AWAITING_APPROVAL", approvalToken, pendingStart: new Date(`${monday}T20:00:00Z`) } });
    vi.mocked(sendMail).mockClear();
    expect(await decideApproval(approvalToken, false, { userId, name: "Mia" })).toBe("abgelehnt");
    expect(await decideApproval(approvalToken, false, { userId, name: "Mia" })).toBe("erledigt");
    expect(vi.mocked(sendMail).mock.calls.map(([to]) => to)).toEqual([customer.customerEmail]);
    const [entry, before] = await readActivity({ organizationId: orgId, text: { contains: "Ausnahmezeit" } }, 10, "UTC", teamTexts("DE"));
    expect(entry).toMatchObject({ userId, text: expect.stringMatching(/ um 20:00 Uhr abgelehnt$/), bookingId: null });
    expect(before.text).toContain("freigegeben");
  });

  it("stellt nur eine Anfrage, wenn der Gastgeber jeden Termin bestätigen möchte", async () => {
    const { eventTypeId } = await db.negotiation.findUniqueOrThrow({ where: { id: negId } });
    await db.eventType.update({ where: { id: eventTypeId }, data: { requiresConfirmation: true } });
    const start = async (data: object = {}) =>
      (await db.negotiation.create({ data: { organizationId: orgId, eventTypeId, customerName: "Kim", customerEmail: `kim2-${suffix}@example.com`, timeZone: "Europe/Berlin", ...data } })).id;
    let system = "";
    let result: unknown;
    create
      .mockImplementationOnce(async (request) => {
        system = request.system;
        return toolUse("t7", "book_time", { start: `${monday} 10:00` });
      })
      .mockImplementationOnce(async ({ messages }) => {
        result = lastResult(messages);
        throw new Error("Ausfall nach der Anfrage");
      });
    const res = await runNegotiationTurn(await start(), "Montag um zehn passt.");
    expect(system).toContain("zuerst eine Anfrage");
    expect(result).toMatchObject({ requested: true });
    expect(res).toMatchObject({ status: "BOOKED", booked: { pending: true } });
    expect(res.transcript.at(-1)?.text).toContain("Ihre Anfrage ist gesendet");

    // Dasselbe, wenn nur die Termine des Assistenten freigegeben werden sollen. Die Zeit liegt in der normalen Verfügbarkeit.
    const { negotiation } = await db.eventType.findUniqueOrThrow({ where: { id: eventTypeId } });
    await db.eventType.update({ where: { id: eventTypeId }, data: { requiresConfirmation: false, negotiation: { ...(negotiation as object), approval: "always" } } });
    create
      .mockImplementationOnce(async (request) => {
        system = request.system;
        return toolUse("t8", "book_time", { start: `${monday} 12:00` });
      })
      .mockResolvedValueOnce(text("Ich habe angefragt."));
    system = "";
    const asked = await runNegotiationTurn(await start(), "Montag um zwölf passt.");
    expect(system).toContain("zuerst eine Anfrage");
    expect(asked).toMatchObject({ status: "BOOKED", booked: { pending: true } });
    expect(await db.booking.findUniqueOrThrow({ where: { id: asked.booked!.id } })).toMatchObject({ status: "PENDING", meetingUrl: null });

    // Mehrere Vorschläge: Der Gastgeber sucht sich einen aus. Ist er belegt, bleiben die anderen.
    const { decideApproval } = await import("./approval");
    let tooMany: unknown;
    create
      .mockResolvedValueOnce(toolUse("t9", "request_host_approval", { starts: ["09:00", "13:00", "14:00", "15:00"].map((t) => `${monday} ${t}`), reason: "" }))
      .mockImplementationOnce(async ({ messages }) => {
        tooMany = lastResult(messages);
        return toolUse("t10", "request_host_approval", { starts: [`${monday} 15:00`, `${monday} 09:00`, `${monday} 17:00`], reason: "" });
      })
      .mockResolvedValueOnce(text("Ich habe gefragt."));
    const several = await start();
    expect((await runNegotiationTurn(several, "Neun, fünfzehn oder siebzehn Uhr passen.")).status).toBe("AWAITING_APPROVAL");
    expect(tooMany).toHaveProperty("error");
    const asking = await db.negotiation.findUniqueOrThrow({ where: { id: several } });
    expect(asking.pendingStarts).toHaveLength(3);
    const [nine, fifteen] = asking.pendingStarts;
    expect(asking.pendingStart).toEqual(nine);
    expect(await decideApproval(asking.approvalToken!, true, undefined, new Date(0))).toBe("erledigt");
    const other = await db.booking.create({ data: { organizationId: orgId, eventTypeId, hostId: userId, startTime: nine, endTime: new Date(nine.getTime() + 3600_000) } });
    expect(await decideApproval(asking.approvalToken!, true, undefined, nine)).toBe("vergeben");
    expect((await db.negotiation.findUniqueOrThrow({ where: { id: several } })).pendingStarts).toEqual(asking.pendingStarts.slice(1));
    expect(await decideApproval(asking.approvalToken!, true, undefined, fifteen)).toBe("gebucht");
    const taken = await db.negotiation.findUniqueOrThrow({ where: { id: several } });
    expect(await db.booking.findUniqueOrThrow({ where: { id: taken.bookingId! } })).toMatchObject({ status: "CONFIRMED", startTime: fifteen });
    await db.booking.deleteMany({ where: { id: { in: [other.id, taken.bookingId!] } } });

    // Hat der Gastgeber die Zeit schon freigegeben, muss er nicht noch einmal zustimmen
    const approvalToken = `frei-${suffix}`;
    const id = await start({ status: "AWAITING_APPROVAL", approvalToken, pendingStart: new Date(`${monday}T14:00:00Z`) });
    expect(await decideApproval(approvalToken, true)).toBe("gebucht");
    const { bookingId } = await db.negotiation.findUniqueOrThrow({ where: { id } });
    expect((await db.booking.findUniqueOrThrow({ where: { id: bookingId! } })).status).toBe("CONFIRMED");
  });
});
