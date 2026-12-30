import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { teamTexts } from "@/lib/texts/team";

const t = teamTexts("DE");

const hasDb = !!process.env.DATABASE_URL;
const session = vi.hoisted(() => ({ requireMember: vi.fn(), requireManager: vi.fn(), editorOf: vi.fn(async () => null) }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), ...session }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), redirect: vi.fn() }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/domains", async (orig) => ({ ...(await orig<typeof import("@/lib/domains")>()), checkDomainTxt: vi.fn(async () => true) }));
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "e", meetUrl: null })),
  updateGoogleEvent: vi.fn(async () => true),
  cancelGoogleEvent: vi.fn(async () => {}),
}));

describe.skipIf(!hasDb)("Protokoll", async () => {
  const { db } = await import("@/lib/db");
  const { historyOf, readActivity } = await import("@/lib/activity");
  const actions = await import("../actions");
  const team = await import("../team/actions");
  const settings = await import("../settings/actions");
  const branding = await import("../gestaltung/actions");
  const integrations = await import("../integrationen/actions");
  const customers = await import("../kunden/actions");
  const requests = await import("@/app/booking/anfrage/actions");
  const confirm = await import("@/app/api/v1/bookings/[id]/confirm/route");
  const move = await import("@/app/api/v1/bookings/[id]/reschedule/route");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("@/lib/booking");
  const { cancelFollowing } = await import("@/lib/series");
  const { loadEventTypeById } = await import("@/lib/slots");
  const { generateApiKey } = await import("@/lib/integrations/apiKeys");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let seen = 0;

  async function signIn(index: number) {
    const org = await db.organization.findUniqueOrThrow({ where: { id: f.org.id } });
    const user = f.hosts[index];
    const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
    session.requireMember.mockResolvedValue({ org, user, membership, memberships: [] });
    session.requireManager.mockResolvedValue({ org, user, membership });
  }
  const form = (values: Record<string, string | string[]> = {}) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(values)) for (const one of [v].flat()) data.append(k, one);
    return data;
  };
  /** Was seit dem letzten Aufruf dazukam, das Älteste zuerst, als „Wer Text“ */
  async function news() {
    const entries = await readActivity({ organizationId: f.org.id, id: { gt: seen } }, 100, "UTC", t);
    seen = entries[0]?.id ?? seen;
    return entries.reverse().map((e) => `${e.who} ${e.text}`);
  }
  const when = (time: Date) => `${time.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} um ${time.toISOString().slice(11, 16)} Uhr`;
  const book = async (eventTypeId: string, start: Date, more = {}) =>
    createBooking((await loadEventTypeById(eventTypeId))!, { start, name: "Kim Kunde", email: "kim@example.com", timeZone: "UTC", guests: [] }, more);

  beforeAll(async () => {
    f = await createFixture("protokoll", 3);
    await signIn(0);
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await signIn(0);
    mail.sendMail.mockClear();
  });

  it("nennt bei Meeting-Typen, was sich geändert hat, und schweigt, wenn nichts anders ist", async () => {
    const values = {
      title: "Erstgespräch", durationMin: "30", bufferBeforeMin: "0", bufferAfterMin: "0", minNoticeMin: "60", maxDaysAhead: "30", slotStepMin: "15",
      mode: "ROUND_ROBIN", locationType: "PHONE", locationValue: "", maxGuests: "0", visibility: "public", changeNoticeMin: "0", hostIds: [f.hosts[1].id, f.hosts[0].id],
    };
    await actions.createEventType(null, form(values));
    const { id } = await db.eventType.findFirstOrThrow({ where: { organizationId: f.org.id, slug: "erstgespraech" } });
    expect(await actions.updateEventType(id, null, form(values))).toMatchObject({ ok: true });
    expect(await news()).toEqual(["Gastgeber 1 hat den Meeting-Typ „Erstgespräch“ angelegt"]);

    const question = JSON.stringify([{ id: "a", text: "Worum geht es?", kind: "text", required: false, options: [] }]);
    await actions.updateEventType(id, null, form({ ...values, durationMin: "45", bufferAfterMin: "10", bufferBeforeMin: "10", [`weight_${f.hosts[1].id}`]: "3", intake_enabled: "on", intake_questions: question }));
    expect(await news()).toEqual(["Gastgeber 1 hat den Meeting-Typ „Erstgespräch“ geändert: Dauer, Gastgeber, Pausen, Fragen"]);
    await actions.updateEventType(id, null, form({ ...values, durationMin: "45", bufferAfterMin: "10", bufferBeforeMin: "10", [`weight_${f.hosts[1].id}`]: "3", intake_enabled: "on", intake_questions: question, visibility: "off" }));
    expect(await news()).toEqual(["Gastgeber 1 hat den Meeting-Typ „Erstgespräch“ geändert: Sichtbarkeit"]);

    await actions.toggleEventType(id, null, form());
    await actions.toggleEventType(id, null, form());
    await actions.duplicateEventType(id, null, form());
    await actions.deleteEventType(id, null, form());
    await actions.deleteEventType(id, null, form());
    expect(await news()).toEqual(["wieder freigegeben", "pausiert", "kopiert", "gelöscht"].map((what) => `Gastgeber 1 hat den Meeting-Typ „Erstgespräch“ ${what}`));
  });

  it("hält Einladungen und Rollen fest und schreibt den Inhabern, wenn jemand mehr darf", async () => {
    const [owner, second, third] = f.hosts;
    const membershipOf = (userId: string) => db.membership.findFirstOrThrow({ where: { userId } });
    expect(await team.inviteMember(null, form({ email: "neu@example.com", role: "MEMBER" }))).toMatchObject({ ok: true });
    expect(mail.sendMail.mock.calls.map(([to]) => to)).toEqual(["neu@example.com"]);
    const invitation = await db.invitation.findFirstOrThrow({ where: { organizationId: f.org.id, email: "neu@example.com" } });
    await team.revokeInvitation(invitation.id, null, form());
    await team.revokeInvitation(invitation.id, null, form());
    expect(await news()).toEqual(["Gastgeber 1 hat neu@example.com als Mitglied eingeladen", "Gastgeber 1 hat die Einladung an neu@example.com zurückgezogen"]);

    mail.sendMail.mockClear();
    const target = await membershipOf(second.id);
    await team.changeRole(target.id, null, form({ role: "ADMIN" }));
    await team.changeRole(target.id, null, form({ role: "ADMIN" }));
    expect(await news()).toEqual(["Gastgeber 1 hat die Rolle von Gastgeber 2 geändert: Admin statt Mitglied"]);
    expect(mail.sendMail.mock.calls.map(([to, subject]) => [to, subject])).toEqual([[owner.email, `Neuer Admin bei ${f.org.name}`]]);
    expect(mail.sendMail.mock.calls[0][2]).toContain("du hast Gastgeber 2 zum Admin gemacht. Admins sehen alle Termine");

    // Macht der Admin etwas, erfahren es er und der Inhaber
    await signIn(1);
    mail.sendMail.mockClear();
    await team.inviteMember(null, form({ email: "chef@example.com", role: "ADMIN" }));
    const texts = new Map(mail.sendMail.mock.calls.map(([to, , text]) => [to, text]));
    expect([...texts.keys()].sort()).toEqual([owner.email, second.email, "chef@example.com"].sort());
    expect(texts.get(owner.email!)).toContain("Gastgeber 2 hat chef@example.com als Admin eingeladen.");
    expect(texts.get(owner.email!)).toContain("Dann frag nach und zieh die Einladung zurück.");
    expect(texts.get(second.email!)).toContain("melde unter „Mein Konto“ alle anderen Geräte ab");

    await team.removeMember((await membershipOf(third.id)).id, null, form());
    expect(await news()).toEqual(["Gastgeber 2 hat chef@example.com als Admin eingeladen", "Gastgeber 2 hat Gastgeber 3 aus dem Team entfernt"]);
    await db.membership.create({ data: { userId: third.id, organizationId: f.org.id, role: "MEMBER" } });
    await signIn(2);
    await team.removeMember((await membershipOf(third.id)).id, null, form());
    expect(await news()).toEqual(["Gastgeber 3 hat das Team verlassen"]);
    await db.membership.create({ data: { userId: third.id, organizationId: f.org.id, role: "MEMBER" } });
    await signIn(0);
  });

  it("hält Einstellungen und Gestaltung nur fest, wenn sich etwas ändert", async () => {
    const legal = { imprintUrl: "https://www.firma.de/impressum", privacyUrl: "", mailFooter: "Firma GmbH" };
    const look = { brandColor: "#112233", fontStyle: "MODERN", buttonStyle: "ROUND", pageTheme: "LIGHT", language: "DE", salutation: "SIE", welcomeTitle: "Willkommen" };
    const { fontStyle, buttonStyle, pageTheme } = await db.organization.findUniqueOrThrow({ where: { id: f.org.id } });
    const everything = async () => {
      await signIn(0);
      const results = [
        await settings.saveReminders(null, form({ reminder: ["30", "2880"] })),
        await settings.saveLegalLinks(null, form(legal)),
        await settings.saveDataPolicy(null, form({ retention: "12", ownOnly: "on" })),
        await branding.updateBranding(null, form({ ...look, fontStyle, buttonStyle, pageTheme })),
        await team.updateOrganization(null, form({ name: "Neue Firma", companyName: "Firma AG", slug: f.org.slug })),
      ];
      expect(results.map((r) => r?.ok)).toEqual(results.map(() => true));
    };
    await everything();
    expect(await news()).toEqual([
      "Gastgeber 1 hat die Erinnerungen geändert",
      "Gastgeber 1 hat die Pflichtangaben geändert: Impressum, Angaben unter E-Mails",
      "Gastgeber 1 hat eingestellt, dass Kundendaten nach 1 Jahr gelöscht werden",
      "Gastgeber 1 hat eingestellt, dass Mitglieder nur ihre eigenen Termine und Kunden sehen",
      "Gastgeber 1 hat die Gestaltung geändert: Farbe, Begrüßung",
      `Gastgeber 1 hat die Organisation umbenannt: „Neue Firma“ statt „${f.org.name}“`,
      "Gastgeber 1 hat den Firmennamen im Betreff von Terminen geändert: „Firma AG“",
    ]);
    await everything();
    expect(await news()).toEqual([]);

    const domain = `termine.${f.org.slug}.example`;
    await settings.setCustomDomain(null, form({ domain }));
    await signIn(0);
    await settings.verifyCustomDomain(null, form());
    await signIn(0);
    await settings.verifyCustomDomain(null, form());
    await settings.removeCustomDomain(null, form());
    expect(await news()).toEqual([`hat die Domain ${domain} eingetragen`, `hat die Domain ${domain} in Betrieb genommen`, `hat die Domain ${domain} entfernt`].map((text) => `Gastgeber 1 ${text}`));
    await db.organization.update({ where: { id: f.org.id }, data: { retentionMonths: null, retentionSetAt: null } });
  });

  it("meldet neue Zugänge für fremde Programme, ohne geheime Teile der Adresse zu verraten", async () => {
    await signIn(1); // Admin
    await integrations.createWebhook(null, form({ url: "https://hooks.example.com/geheim123", events: "booking.created" }));
    expect(await integrations.createApiKey({}, form({ name: "n8n" }))).toMatchObject({ key: expect.any(String) });
    expect(await db.apiKey.findFirst({ where: { organizationId: f.org.id } })).toMatchObject({ readOnly: false });
    const [owner, admin] = f.hosts;
    const { name } = await db.organization.findUniqueOrThrow({ where: { id: f.org.id } });
    expect(mail.sendMail.mock.calls.map(([to, subject]) => `${to} ${subject}`).sort()).toEqual(
      [owner, admin].flatMap(({ email }) => [`${email} Neuer API-Schlüssel bei ${name}`, `${email} Neuer Webhook bei ${name}`]).sort(),
    );
    for (const [, , text, html] of mail.sendMail.mock.calls) expect(`${text}${html}`).not.toContain("geheim123");
    const [hook, key] = [await db.webhook.findFirstOrThrow({ where: { organizationId: f.org.id } }), await db.apiKey.findFirstOrThrow({ where: { organizationId: f.org.id } })];
    await integrations.toggleWebhook(hook.id, null, form());
    await integrations.deleteWebhook(hook.id, null, form());
    await integrations.deleteWebhook(hook.id, null, form());
    await integrations.deleteApiKey(key.id, null, form());
    expect(await integrations.createApiKey({}, form({ name: "Kurz", days: "31" }))).toEqual({ error: "Bitte wähle aus, wie lange der Schlüssel gilt." });
    await integrations.createApiKey({}, form({ name: "Kurz", days: "30" }));
    const { expiresAt } = await db.apiKey.findFirstOrThrow({ where: { organizationId: f.org.id } });
    expect(Math.round((expiresAt!.getTime() - Date.now()) / 86_400_000)).toBe(30);
    expect(await news()).toEqual(
      ["hat einen Webhook an hooks.example.com angelegt", "hat den API-Schlüssel „n8n“ angelegt", "hat den Webhook an hooks.example.com pausiert", "hat den Webhook an hooks.example.com gelöscht", "hat den API-Schlüssel „n8n“ widerrufen", `hat den API-Schlüssel „Kurz“ angelegt, gültig bis ${when(expiresAt!)}`].map((text) => `Gastgeber 2 ${text}`),
    );
    await signIn(0);
  });

  it("zeigt bei Terminen, wer im Team etwas geändert hat, aber keine Kunden", async () => {
    const [owner, admin] = f.hosts;
    const et = await f.eventType({ slotStepMin: 15 });
    const by = { userId: owner.id, name: "Gastgeber 1" };
    const [monday, tuesday] = [inDays(5, "09:00"), inDays(6, "10:00")];

    // Was Kunden selbst tun, steht nicht im Protokoll
    const own = await book(et.id, inDays(4, "09:00"));
    const moved = await rescheduleBooking(own.manageToken, inDays(4, "12:00"));
    await cancelBooking(moved.manageToken);
    expect(await news()).toEqual([]);

    const booking = await book(et.id, monday);
    await actions.handOverBooking(null, form({ id: booking.id, to: admin.id }));
    await actions.moveBookingFromDashboard(null, form({ id: booking.id, start: tuesday.toISOString() }));
    const current = await db.booking.findFirstOrThrow({ where: { rescheduledFromId: booking.id } });
    await actions.cancelBookingFromDashboard(null, form({ id: current.id }));
    await actions.cancelBookingFromDashboard(null, form({ id: current.id }));
    expect(await news()).toEqual([
      `Gastgeber 1 hat den Termin am ${when(monday)} von Gastgeber 1 an Gastgeber 2 übergeben`,
      `Gastgeber 1 hat den Termin vom ${when(monday)} auf den ${when(tuesday)} verschoben`,
      `Gastgeber 1 hat den Termin am ${when(tuesday)} abgesagt`,
    ]);
    // Am Termin selbst steht, was ihn betrifft, auch aus der Zeit vor dem Verschieben
    const ends = async (id: string) => (await historyOf(id, "UTC", t)).map((e) => e.text.split(" ").at(-1));
    expect(await ends(current.id)).toEqual(["abgesagt", "verschoben", "übergeben"]);
    expect(await ends(booking.id)).toEqual(["übergeben"]);
    expect(await ends("gibt-es-nicht")).toEqual([]);

    const past = await db.booking.create({ data: { organizationId: f.org.id, eventTypeId: et.id, hostId: owner.id, startTime: inDays(-2, "09:00"), endTime: inDays(-2, "09:30"), attendees: { create: { name: "Kim Kunde", email: "kim@example.com" } } }, include: { attendees: true } });
    for (const missed of ["1", "1", "0"]) await actions.markNoShow(null, form({ id: past.id, missed }));
    expect(await news()).toEqual(["vermerkt", "zurückgenommen"].map((what) => `Gastgeber 1 hat beim Termin am ${when(past.startTime)} „nicht erschienen“ ${what}`));

    // Eine Serie ist ein Eintrag, ihre Absage einer pro Termin
    const starts = [7, 14].map((day) => inDays(day, "15:00"));
    await actions.enterBookingFromDashboard(null, form({ typ: et.slug, start: starts.map((s) => s.toISOString()), name: "Kim Kunde", email: "kim@example.com" }));
    expect(await news()).toEqual([`Gastgeber 1 hat eine Serie mit 2 Terminen ab dem ${when(starts[0])} eingetragen`]);
    const { BOOKING_DETAILS } = await import("@/lib/bookingEffects");
    await cancelFollowing(await db.booking.findFirstOrThrow({ where: { eventTypeId: et.id, startTime: starts[0] }, include: BOOKING_DETAILS }), { by, role: "OWNER" });
    expect((await news()).sort()).toEqual(starts.map((start) => `Gastgeber 1 hat den Termin am ${when(start)} abgesagt`).sort());

    await customers.deleteCustomerData(past.attendees[0].id, null, form());
    expect(await news()).toEqual(["Gastgeber 1 hat alle Daten eines Kunden gelöscht"]);
    const texts = await db.activity.findMany({ where: { organizationId: f.org.id }, select: { text: true } });
    expect(texts.filter(({ text }) => /kim/i.test(text))).toEqual([]);
  });

  it("nennt bei Gruppen den Teilnehmer nicht und führt alles beim ganzen Termin", async () => {
    const et = await f.eventType({ seats: 5, slotStepMin: 15 });
    const [start, later, other] = [inDays(8, "09:00"), inDays(8, "12:00"), inDays(9, "09:00")];
    const [first, second] = [await book(et.id, start), await book(et.id, start)];
    expect(second.groupId).toBe(first.groupId);
    await actions.cancelBookingFromDashboard(null, form({ id: first.id }));
    await actions.enterBookingFromDashboard(null, form({ typ: et.slug, start: start.toISOString(), name: "Kim Kunde" }));
    await actions.moveBookingFromDashboard(null, form({ id: second.groupId!, start: later.toISOString() }));
    await actions.cancelBookingFromDashboard(null, form({ id: second.groupId! }));
    const expected = [
      `hat einen Teilnehmer vom Termin am ${when(start)} abgemeldet`,
      `hat einen Teilnehmer für den ${when(start)} eingetragen`,
      `hat den Termin vom ${when(start)} auf den ${when(later)} verschoben`,
      `hat den Termin am ${when(later)} für alle abgesagt`,
    ];
    expect(await news()).toEqual(expected.map((text) => `Gastgeber 1 ${text}`));
    expect((await readActivity({ bookingId: second.groupId! }, 10, "UTC", t)).map((e) => e.text).reverse()).toEqual(expected);

    const single = await book(et.id, later);
    await actions.moveBookingFromDashboard(null, form({ id: single.id, start: other.toISOString() }));
    expect(await news()).toEqual([`Gastgeber 1 hat einen Teilnehmer vom ${when(later)} auf den ${when(other)} umgebucht`]);
  });

  it("unterscheidet bei Anfragen zwischen Person, Link aus der Mail und fremdem Programm", async () => {
    const et = await f.eventType({ requiresConfirmation: true, slotStepMin: 15 });
    const starts = [10, 11, 12, 13].map((day) => inDays(day, "09:00"));
    const [byLink, refused, byApi, byPerson] = [await book(et.id, starts[0]), await book(et.id, starts[1]), await book(et.id, starts[2]), await book(et.id, starts[3])];
    const answer = (request: { startTime: Date }) => form({ start: request.startTime.toISOString() });
    expect(await requests.acceptRequest(byLink.approvalToken!, null, answer(byLink))).toMatchObject({ ok: true });
    expect(await requests.refuseRequest(refused.approvalToken!, null, answer(refused))).toMatchObject({ ok: true });
    await actions.cancelBookingFromDashboard(null, form({ id: byPerson.id }));
    const { key, prefix, hash } = generateApiKey();
    await db.apiKey.create({ data: { organizationId: f.org.id, name: "Test", prefix, hash } });
    const call = (id: string, body: unknown = {}) => [new Request("http://localhost/api", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }] as const;
    expect((await confirm.POST(...(call(byApi.id) as unknown as Parameters<typeof confirm.POST>))).status).toBe(200);
    const later = inDays(12, "15:00");
    expect((await move.POST(...(call(byApi.id, { start: later.toISOString() }) as unknown as Parameters<typeof move.POST>))).status).toBe(201);
    expect(await news()).toEqual([
      `Jemand mit dem Link aus der E-Mail hat die Anfrage für den ${when(starts[0])} bestätigt`,
      `Jemand mit dem Link aus der E-Mail hat die Anfrage für den ${when(starts[1])} abgelehnt`,
      `Gastgeber 1 hat die Anfrage für den ${when(starts[3])} abgelehnt`,
      `Ein anderes Programm hat die Anfrage für den ${when(starts[2])} bestätigt`,
      `Ein anderes Programm hat den Termin vom ${when(starts[2])} auf den ${when(later)} verschoben`,
    ]);
  });

  it("nennt gesperrte Tage nur bei anderen und ohne Grund", async () => {
    const days = { von: inDays(20, "00:00").toISOString().slice(0, 10), bis: inDays(20, "00:00").toISOString().slice(0, 10), sperren: "on" };
    expect(await actions.saveAbsence(null, form({ ...days, person: f.hosts[0].id }))).toMatchObject({ ok: true });
    expect(await news()).toEqual([]);
    expect(await actions.saveAbsence(null, form({ ...days, person: f.hosts[1].id, note: "Grippe" }))).toMatchObject({ ok: true });
    expect(await actions.endAbsence(null, form({ ...days, person: f.hosts[1].id }))).toMatchObject({ ok: true });
    const { periodText } = await import("@/lib/absencePlan");
    const day = periodText({ from: days.von, to: days.bis }).de;
    expect(await news()).toEqual([`Gastgeber 1 hat Buchungen bei Gastgeber 2 ${day} gesperrt`, `Gastgeber 1 hat Buchungen bei Gastgeber 2 ${day} wieder freigegeben`]);
  });
});
