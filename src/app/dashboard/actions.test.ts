import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const session = vi.hoisted(() => ({ requireMember: vi.fn(), requireManager: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), redirect: vi.fn() }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/google", () => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(async () => ({ eventId: "e", meetUrl: null })), cancelGoogleEvent: vi.fn(async () => {}) }));

describe.skipIf(!hasDb)("Aktionen im Dashboard", async () => {
  const { db } = await import("@/lib/db");
  const actions = await import("./actions");
  const team = await import("./team/actions");
  const settings = await import("./settings/actions");
  const branding = await import("./gestaltung/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  const { png } = await import("@/test/png");
  let f: Awaited<ReturnType<typeof createFixture>>;

  /** Meldet einen Gastgeber an; der erste ist Inhaber */
  async function signIn(index: number) {
    const user = f.hosts[index];
    const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
    session.requireMember.mockResolvedValue({ org: f.org, user, membership, memberships: [] });
    session.requireManager.mockResolvedValue({ org: f.org, user, membership });
    return membership;
  }
  const form = (values: Record<string, string | string[]>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) data.append(k, one);
    return data;
  };
  /** Ausgefülltes Meeting-Typ-Formular */
  const eventForm = (values: Record<string, string | string[]> = {}) =>
    form({
      title: "Erstgespräch", durationMin: "30", bufferBeforeMin: "0", bufferAfterMin: "0", minNoticeMin: "60", maxDaysAhead: "30", slotStepMin: "15",
      mode: "SINGLE", locationType: "PHONE", locationValue: "", maxGuests: "0", visibility: "public", changeNoticeMin: "0", hostIds: f.hosts[0].id,
      neg_hours: JSON.stringify({ "1": [{ start: "08:00", end: "20:00" }] }), ...values,
    });
  const book = async (eventTypeId: string, day: number, hostIndex = 0) =>
    db.booking.create({
      data: {
        organizationId: f.org.id,
        eventTypeId,
        hostId: f.hosts[hostIndex].id,
        startTime: inDays(day, "09:00"),
        endTime: inDays(day, "09:30"),
        attendees: { create: { name: "Kim", email: "kim@example.com" } },
      },
    });

  beforeAll(async () => {
    f = await createFixture("aktionen", 3);
  });
  afterAll(() => f.remove());
  beforeEach(() => mail.sendMail.mockClear());

  it("löscht Meeting-Typen ohne Buchungen, mit Buchungen bleiben Übersicht und Statistik vollständig", async () => {
    await signIn(0);
    const empty = await f.eventType({ slug: "leer" });
    const used = await f.eventType({ slug: "benutzt" });
    const booking = await book(used.id, 3);
    await actions.deleteEventType(empty.id, null, form({}));
    await actions.deleteEventType(used.id, null, form({}));
    expect(await db.eventType.findUnique({ where: { id: empty.id } })).toBeNull();
    expect(await db.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ status: "CONFIRMED" });
    const archived = await db.eventType.findUniqueOrThrow({ where: { id: used.id } });
    expect(archived).toMatchObject({ active: false, archivedAt: expect.any(Date) });
    // Das Kürzel ist wieder frei, und der alte Typ lässt sich nicht versehentlich wieder freigeben
    await f.eventType({ slug: "benutzt" });
    expect(await actions.toggleEventType(used.id, null, form({}))).toMatchObject({ ok: false });
  });

  it("sagt mit Grund ab, aber nur mit Berechtigung und vor dem Termin", async () => {
    const et = await f.eventType();
    const booking = await book(et.id, 4, 0);
    await signIn(1); // Mitglied, nicht Gastgeber dieses Termins
    expect(await actions.cancelBookingFromDashboard(null, form({ id: booking.id }))).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    await signIn(0);
    expect(await actions.cancelBookingFromDashboard(null, form({ id: booking.id, reason: "Krank" }))).toMatchObject({ ok: true });
    expect(mail.sendMail.mock.calls.map(([to]) => to)).toEqual(["kim@example.com"]); // der Gastgeber hat selbst abgesagt
    expect(mail.sendMail.mock.calls[0][2]).toContain("Grund: Krank");

    const started = await book(et.id, -1);
    expect(await actions.cancelBookingFromDashboard(null, form({ id: started.id }))).toMatchObject({ ok: false, message: expect.stringContaining("schon begonnen") });
  });

  it("lässt Mitglieder selbst gehen, aber nicht andere entfernen oder den letzten Inhaber", async () => {
    const owner = await db.membership.findFirstOrThrow({ where: { userId: f.hosts[0].id } });
    const me = await signIn(1);
    expect(await team.removeMember(owner.id, null, form({}))).toMatchObject({ ok: false });
    await f.eventType({ hosts: { create: { userId: f.hosts[1].id } } });
    expect(await team.removeMember(me.id, null, form({}))).toMatchObject({ ok: true });
    expect(await db.membership.findUnique({ where: { id: me.id } })).toBeNull();
    expect(await db.eventTypeHost.count({ where: { userId: f.hosts[1].id, eventType: { organizationId: f.org.id } } })).toBe(0);
    await signIn(0);
    expect(await team.removeMember(owner.id, null, form({}))).toMatchObject({ ok: false, message: expect.stringContaining("mindestens einen Inhaber") });
  });

  it("räumt gescheiterte Nacharbeiten nur in der eigenen Organisation weg", async () => {
    await signIn(0);
    const other = await createFixture("fremd");
    const failed = (organizationId: string) =>
      db.job.create({ data: { organizationId, kind: "mail", payload: { to: "x@example.com", subject: "B", text: "T", html: "" }, runAt: new Date(), attempts: 8, failedAt: new Date() } });
    const [mine, again, foreign] = [await failed(f.org.id), await failed(f.org.id), await failed(other.org.id)];
    await actions.settleJob(null, form({ id: String(mine.id), step: "done" }));
    await actions.settleJob(null, form({ id: String(foreign.id), step: "done" }));
    expect(await db.job.findUnique({ where: { id: mine.id } })).toBeNull();
    expect(await db.job.findUnique({ where: { id: foreign.id } })).not.toBeNull();
    expect(mail.sendMail).not.toHaveBeenCalled();
    await actions.settleJob(null, form({ id: String(again.id), step: "retry" }));
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(await db.job.findUnique({ where: { id: again.id } })).toBeNull();
    await other.remove();
  });

  it("prüft Meeting-Typen beim Speichern", async () => {
    await signIn(0);
    const outsider = await createFixture("aussen");
    const save = (values: Record<string, string | string[]>) => actions.createEventType(null, eventForm(values));
    const rejected: [Record<string, string | string[]>, string][] = [
      [{ hostIds: [] }, "mindestens eine Person"],
      [{ hostIds: outsider.hosts[0].id }, "nicht mehr im Team"],
      [{ mode: "COLLECTIVE", [`optional_${f.hosts[0].id}`]: "on" }, "Mindestens eine Person muss"],
      [{ locationType: "CUSTOM_LINK", locationValue: "javascript:alert(1)" }, "vollständigen Link"],
      [{ neg_enabled: "on", neg_hours: JSON.stringify({ "1": [{ start: "18:00", end: "08:00" }] }) }, "Das Ende muss nach dem Beginn liegen"],
      [{ intake_enabled: "on", intake_questions: "[]" }, "mindestens eine Frage"],
      [{ intake_enabled: "on", intake_questions: JSON.stringify([{ id: "a", text: "Farbe?", kind: "select", options: ["Rot"] }]) }, "„Farbe?“ mindestens zwei"],
      [{ intake_enabled: "on", intake_questions: JSON.stringify([{ id: "a", text: "" }]) }, "prüfe deine Fragen"],
      [{ maxPerDay: "0" }, ""],
      [{ maxPerWeek: "1.5" }, ""],
      [{ durationMin: "0" }, ""],
    ];
    for (const [values, message] of rejected) expect(await save(values)).toMatchObject({ ok: false, message: expect.stringContaining(message) });
    expect(await db.eventType.count({ where: { organizationId: f.org.id, slug: "erstgespraech" } })).toBe(0);
    await outsider.remove();

    // „Eine Person“ nimmt nur den ersten Gastgeber, auch wenn mehrere mitgeschickt werden
    await save({ hostIds: f.hosts.slice(0, 1).concat(f.hosts[2]).map((h) => h.id) });
    const created = await db.eventType.findFirstOrThrow({ where: { organizationId: f.org.id, slug: "erstgespraech" }, include: { hosts: true } });
    expect(created.hosts.map((h) => h.userId)).toEqual([f.hosts[0].id]);
    expect(await save({})).toMatchObject({ ok: false, message: expect.stringContaining("gehört schon zu einem anderen") });
  });

  it("speichert Sichtbarkeit, Limits, Frist und Fragen", async () => {
    await signIn(0);
    const et = await f.eventType({ slug: "regeln" });
    const questions = [{ id: "a", text: "Farbe?", kind: "select", required: true, options: ["Rot", "Blau"] }];
    const save = (values: Record<string, string>) => actions.updateEventType(et.id, null, eventForm({ title: "Regeln", slug: "regeln", ...values }));
    const saved = () => db.eventType.findUniqueOrThrow({ where: { id: et.id } });
    expect(
      await save({ visibility: "link", maxPerDay: "3", maxPerWeek: "", changeNoticeMin: "1440", intake_enabled: "on", intake_mode: "form", intake_intro: "Kurz", intake_questions: JSON.stringify(questions) }),
    ).toMatchObject({ ok: true });
    expect(await saved()).toMatchObject({ active: true, listed: false, maxPerDay: 3, maxPerWeek: null, changeNoticeMin: 1440, intake: { enabled: true, mode: "form", intro: "Kurz", questions } });
    // Beim Pausieren merkt sich der Meeting-Typ, dass er nicht auf der Buchungsseite stand
    await save({ visibility: "off" });
    expect(await saved()).toMatchObject({ active: false, listed: false, maxPerDay: null, changeNoticeMin: 0 });
    await actions.toggleEventType(et.id, null, form({}));
    expect(await saved()).toMatchObject({ active: true, listed: false });
  });

  it("speichert Arbeitszeiten mit eigenem Tageslimit", async () => {
    await signIn(0);
    const weekly = JSON.stringify({ "1": [{ start: "09:00", end: "17:00" }] });
    const save = (maxPerDay: string) => actions.saveSchedule(null, form({ timeZone: "Europe/Berlin", weekly, exceptions: "[]", maxPerDay }));
    const saved = async () => (await db.schedule.findUniqueOrThrow({ where: { userId: f.hosts[0].id } })).maxPerDay;
    expect(await save("4")).toMatchObject({ ok: true });
    expect(await saved()).toBe(4);
    expect(await save("-1")).toMatchObject({ ok: false });
    expect(await saved()).toBe(4);
    await save("");
    expect(await saved()).toBeNull();
  });

  it("kopiert einen Meeting-Typ vollständig, aber pausiert", async () => {
    await signIn(0);
    const original = await f.eventType({
      slug: "original",
      title: "Original",
      mode: "ROUND_ROBIN",
      bufferAfterMin: 15,
      intake: { enabled: true, intro: "Kurz", questions: [{ id: "q1", label: "Thema?", required: true }] },
      hosts: { create: [{ userId: f.hosts[0].id, weight: 3 }, { userId: f.hosts[2].id }] },
    });
    for (const slug of ["original-kopie", "original-kopie-2"]) {
      await actions.duplicateEventType(original.id, null, form({}));
      const copy = await db.eventType.findFirstOrThrow({ where: { organizationId: f.org.id, slug }, include: { hosts: { orderBy: { weight: "desc" } } } });
      expect(copy).toMatchObject({ title: "Original (Kopie)", active: false, mode: "ROUND_ROBIN", bufferAfterMin: 15, intake: original.intake });
      expect(copy.hosts.map((h) => h.weight)).toEqual([3, 1]);
    }
  });

  it("nimmt für Impressum und Datenschutz nur Webadressen an", async () => {
    await signIn(0);
    const links = () => db.organization.findUniqueOrThrow({ where: { id: f.org.id }, select: { imprintUrl: true, privacyUrl: true } });
    for (const imprintUrl of ["javascript:alert(1)", "data:text/html,x", "firma.de/impressum", "https://"]) {
      expect(await settings.saveLegalLinks(null, form({ imprintUrl }))).toMatchObject({ ok: false });
    }
    expect(await links()).toEqual({ imprintUrl: null, privacyUrl: null });
    expect(await settings.saveLegalLinks(null, form({ imprintUrl: "https://firma.de/impressum", privacyUrl: " " }))).toMatchObject({ ok: true });
    expect(await links()).toEqual({ imprintUrl: "https://firma.de/impressum", privacyUrl: null });
    expect(await settings.saveLegalLinks(null, form({ mailFooter: "x".repeat(1001) }))).toMatchObject({ ok: false });
    expect(await settings.saveLegalLinks(null, form({ mailFooter: " Firma GmbH\r\nHRB 1 " }))).toMatchObject({ ok: true });
    expect((await db.organization.findUniqueOrThrow({ where: { id: f.org.id } })).mailFooter).toBe("Firma GmbH\nHRB 1");
  });

  it("merkt sich die Sprache für Kunden, bei Bedarf je Meeting-Typ eine andere", async () => {
    await signIn(0);
    const style = { brandColor: "#17604b", fontStyle: "sans", buttonStyle: "rounded", pageTheme: "light", salutation: "SIE" };
    for (const [language, stored] of [["EN", "EN"], ["BROWSER", null], ["DE", "DE"]] as const) {
      expect(await branding.updateBranding(null, form({ ...style, language }))).toMatchObject({ ok: true });
      expect((await db.organization.findUniqueOrThrow({ where: { id: f.org.id } })).language).toBe(stored);
    }
    expect(await branding.updateBranding(null, form({ ...style, language: "FR" }))).toMatchObject({ ok: false });

    const et = await f.eventType({ slug: "sprache" });
    for (const [language, stored] of [["EN", "EN"], ["", null]] as const) {
      expect(await actions.updateEventType(et.id, null, eventForm({ title: "Sprache", slug: "sprache", language }))).toMatchObject({ ok: true });
      expect((await db.eventType.findUniqueOrThrow({ where: { id: et.id } })).language).toBe(stored);
    }
  });

  it("speichert Logos nur als echtes PNG und räumt sie beim Entfernen weg", async () => {
    await signIn(0);
    const { GET } = await import("@/app/api/logo/[org]/[version]/route");
    const style = { brandColor: "#17604b", fontStyle: "sans", buttonStyle: "rounded", pageTheme: "light", language: "DE", salutation: "SIE" };
    const save = (logo: string) => branding.updateBranding(null, form({ ...style, logo }));
    const logoUrl = async () => (await db.organization.findUniqueOrThrow({ where: { id: f.org.id } })).logoUrl;
    const url = (type: string, data: Buffer) => `data:${type};base64,${data.toString("base64")}`;

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const bad = [url("image/svg+xml", svg), url("image/png", svg), url("image/png", png(1200, 10)), url("image/png", Buffer.concat([png(9, 9), Buffer.alloc(400_000)])), "https://example.com/logo.png"];
    for (const logo of bad) expect(await save(logo)).toMatchObject({ ok: false });
    expect(await logoUrl()).toBeNull();

    const image = png(256, 256);
    expect(await save(url("image/png", image))).toMatchObject({ ok: true });
    const address = (await logoUrl())!;
    const [org, version] = address.split("/").slice(-2);
    const load = (v: string) => GET(new Request("http://localhost"), { params: Promise.resolve({ org, version: v }) });
    const response = await load(version);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(image);
    expect(response.headers.get("cache-control")).toContain("immutable");
    expect((await load("alt")).headers.get("cache-control")).not.toContain("immutable");

    await save(""); // andere Änderung, Logo bleibt
    expect(await logoUrl()).toBe(address);
    await save("entfernen");
    expect(await logoUrl()).toBeNull();
    expect((await load(version)).status).toBe(404);
  });
});
