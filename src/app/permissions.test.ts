import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Ruft jede Aktion der App so auf, wie es ein Angreifer täte: mit gültigen Formularen und den Kennungen einer fremden
 * Organisation. Neue Aktionen sind von selbst dabei. Damit der Test etwas beweist, muss jede am Ende bei jemandem mit
 * Berechtigung klappen.
 */

const hasDb = !!process.env.DATABASE_URL;
const signedIn = vi.hoisted(() => ({ id: null as string | null, org: undefined as string | undefined }));
vi.mock("@/auth", () => ({
  auth: vi.fn(async () => signedIn.id && { user: { id: signedIn.id, email: "wird-nicht-gebraucht@example.com" } }),
  signIn: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => (name === "current_org" && signedIn.org ? { value: signedIn.org } : undefined), set: vi.fn() })) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: vi.fn(async () => true) }));
vi.mock("@/lib/google", () => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async () => ({ eventId: "neu", uid: "neu", meetUrl: null })),
  updateGoogleEvent: vi.fn(async () => true),
  cancelGoogleEvent: vi.fn(async () => {}),
  listGoogleCalendars: vi.fn(async () => [{ id: "primary", name: "Kalender", primary: true, writable: true }]),
  revokeGoogleAccess: vi.fn(async () => {}),
}));
vi.mock("@/lib/security/outbound", async (orig) => ({ ...(await orig<typeof import("@/lib/security/outbound")>()), postToCustomer: vi.fn(async () => 200) }));
vi.mock("@/lib/domains", async (orig) => ({ ...(await orig<typeof import("@/lib/domains")>()), checkDomainTxt: vi.fn(async () => true) }));

type Action = (...args: unknown[]) => Promise<unknown>;

describe.skipIf(!hasDb)("Berechtigungen", async () => {
  const { db } = await import("@/lib/db");
  const { ALWAYS, calendarAccount, createFixture, inDays } = await import("@/test/fixtures");
  const { resetRateLimits } = await import("@/lib/security/rateLimit");
  const here = dirname(fileURLToPath(import.meta.url));
  const files = readdirSync(here, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith("actions.ts"));
  const actions = Object.assign({}, ...(await Promise.all(files.map((file) => import(join(here, file)))))) as Record<string, Action>;

  type Fixture = Awaited<ReturnType<typeof createFixture>>;
  let victim: Fixture;
  let stranger: Fixture;
  /** Kennungen aus der fremden Organisation, für Aktionen mit angehängter Kennung */
  let targets: Record<string, string>;
  /** Ein Formular je Termin, mit gültigen Angaben für alle Aktionen auf einmal */
  let forms: Record<string, () => FormData>;

  beforeAll(async () => {
    [victim, stranger] = await Promise.all([createFixture("opfer", 3), createFixture("fremd", 1)]);
    const { org, hosts: [owner, , colleague] } = victim;
    const [type, unused, course, desk] = [await victim.eventType(), await victim.eventType(), await victim.eventType({ seats: 5 }), await victim.eventType()];
    let hour = 8;
    const book = (eventTypeId: string, more: object = {}, day = 6) => {
      const startTime = inDays(day, `${String(hour++).padStart(2, "0")}:00`);
      return db.booking.create({
        data: { organizationId: org.id, eventTypeId, hostId: owner.id, startTime, endTime: new Date(startTime.getTime() + 30 * 60_000), attendees: { create: { name: "Kim Kunde", email: `kim-${hour}@example.com` } }, ...more },
        include: { attendees: true },
      });
    };
    const [cancelled, moved, handedOver, restored, kept, declined] = [await book(type.id), await book(type.id), await book(type.id), await book(type.id, { calendarGoneAt: new Date(), googleEventId: "weg" }), await book(type.id, { calendarGoneAt: new Date(), googleEventId: "weg" }), await book(type.id, { calendarDeclinedAt: new Date(), googleEventId: "da" })];
    const absent = await book(type.id);
    const [weekly] = [await book(type.id, { seriesId: `serie-${org.slug}` }), await book(type.id, { seriesId: `serie-${org.slug}` })];
    const [past, session, request] = [await book(type.id, {}, -3), await book(course.id, { groupId: `gruppe-${org.slug}` }), await book(type.id, { status: "PENDING", approvalToken: `geheim-${org.slug}` })];
    const [webhook, apiKey, invitation, job, membership] = await Promise.all([
      db.webhook.create({ data: { organizationId: org.id, url: "https://example.com/hook", events: ["booking.created"], secret: "s" } }),
      db.apiKey.create({ data: { organizationId: org.id, name: "Webseite", prefix: "kb_test", hash: `hash-${org.slug}`, createdById: owner.id } }),
      db.invitation.create({ data: { organizationId: org.id, email: "neu@example.com", role: "MEMBER", invitedById: owner.id, expiresAt: inDays(5, "10:00") } }),
      db.job.create({ data: { organizationId: org.id, kind: "mail", payload: {}, runAt: new Date(), failedAt: new Date(), lastError: "Postfach voll" } }),
      db.membership.findFirstOrThrow({ where: { organizationId: org.id, userId: colleague.id } }),
      db.organization.update({ where: { id: org.id }, data: { customDomain: `${org.slug}.example.com` } }),
      db.account.create({ data: { ...calendarAccount(`zweites-${org.slug}`), userId: owner.id } }),
    ]);
    targets = { type: type.id, unused: unused.id, webhook: webhook.id, apiKey: apiKey.id, invitation: invitation.id, membership: membership.id, customer: past.attendees[0].id, account: `google-zweites-${org.slug}`, request: request.id, organization: org.id };

    const shared: Record<string, string> = {
      // Meeting-Typ
      title: "Neu", durationMin: "30", bufferBeforeMin: "0", bufferAfterMin: "0", minNoticeMin: "60", maxDaysAhead: "30", slotStepMin: "15", mode: "SINGLE", locationType: "PHONE",
      maxGuests: "0", visibility: "public", changeNoticeMin: "0", hostIds: owner.id, neg_extendedStart: "08:00", neg_extendedEnd: "20:00",
      // Team, Einstellungen und Gestaltung
      name: org.name, email: "jemand@example.com", role: "ADMIN", domain: `neu-${org.slug}.example.com`, reminder: "60", imprintUrl: "https://example.com/impressum", mailFooter: "Firma GmbH", retention: "12",
      brandColor: "#123456", fontStyle: "serif", buttonStyle: "pill", pageTheme: "tinted", language: "DE", salutation: "DU", logo: "entfernen", confirm: org.name,
      // Verfügbarkeit
      timeZone: "Europe/Berlin", weekly: JSON.stringify(ALWAYS), exceptions: "[]", holidays: "DE", choice: JSON.stringify({ busy: { [`google-1-${org.slug}`]: ["primary"] }, target: { accountId: `google-1-${org.slug}`, calendarId: "primary" } }),
      // Verbindungen
      url: "https://example.com/neu", events: "booking.created",
      // Termine
      typ: desk.slug, bei: owner.id, kunde: past.attendees[0].id, duration: "30", to: colleague.id, reason: "Krank", missed: "1", start: request.startTime.toISOString(),
      // Urlaub und Krankheit, ohne `person` geht es um die eigenen Termine
      von: absent.startTime.toISOString().slice(0, 10), bis: absent.startTime.toISOString().slice(0, 10), sperren: "on", [`termin-${absent.id}`]: colleague.id,
    };
    let count = 0;
    const form = (more: Record<string, string>) => () => {
      const data = new FormData();
      for (const [name, value] of Object.entries({ ...shared, slug: `neu-${++count}-${org.slug}`, ...more })) data.append(name, value);
      return data;
    };
    forms = {
      cancelled: form({ id: cancelled.id }),
      series: form({ id: weekly.id }),
      moved: form({ id: moved.id, start: inDays(7, "12:00").toISOString() }),
      entered: form({ start: inDays(7, "13:00").toISOString() }),
      handedOver: form({ id: handedOver.id }),
      restored: form({ id: restored.id }),
      kept: form({ id: kept.id }),
      declined: form({ id: declined.id }),
      past: form({ id: past.id }),
      session: form({ id: session.groupId!, start: inDays(7, "15:00").toISOString() }),
      job: form({ id: String(job.id), step: "drop" }),
      absence: form({ person: owner.id }),
    };
  });
  // Falsche Angaben schreibt jede Aktion ins Protokoll, und davon gibt es hier viele
  beforeAll(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
  afterAll(async () => {
    vi.restoreAllMocks();
    // Eine eigene neue Organisation darf jeder anlegen
    await db.organization.deleteMany({ where: { memberships: { some: { userId: { in: [...victim.hosts, ...stranger.hosts].map((h) => h.id) } } } } });
    await Promise.all([victim.remove(), stranger.remove()]);
  });

  /** Alles, was der Organisation gehört. `without`: Eigene Angaben darf auch ein Mitglied ändern. */
  async function contents(without?: string) {
    const organizationId = victim.org.id;
    const others = { id: { in: victim.hosts.map((h) => h.id), not: without } };
    return JSON.stringify(
      await Promise.all([
        db.organization.findUnique({ where: { id: organizationId }, include: { memberships: { orderBy: { id: "asc" } }, invitations: { orderBy: { id: "asc" } }, webhooks: { orderBy: { id: "asc" } }, apiKeys: { orderBy: { id: "asc" } } } }),
        db.eventType.findMany({ where: { organizationId }, include: { hosts: { orderBy: { id: "asc" } } }, orderBy: { id: "asc" } }),
        db.booking.findMany({ where: { organizationId }, include: { attendees: { orderBy: { id: "asc" } } }, orderBy: { id: "asc" } }),
        db.job.findMany({ where: { organizationId }, orderBy: { id: "asc" } }),
        db.user.findMany({ where: others, include: { schedule: true, accounts: { orderBy: { providerAccountId: "asc" } } }, orderBy: { id: "asc" } }),
      ]),
    );
  }

  const isRedirect = (err: unknown) => String((err as { digest?: string }).digest).startsWith("NEXT_REDIRECT");
  /** Hat die Aktion getan, was sie soll? Eine Weiterleitung zur Anmeldung zählt nicht. */
  async function succeeds(call: () => Promise<unknown>) {
    try {
      const result = (await call()) as { ok?: boolean; key?: string } | undefined;
      return !!(result?.ok || result?.key);
    } catch (err) {
      return isRedirect(err) && !/\/(login|onboarding);/.test((err as { digest: string }).digest);
    }
  }
  /** Jede Aktion mit jeder Kennung und jedem Formular. Nur was zur Aktion passt, kommt darin über die Prüfung der Angaben hinaus. */
  const attempts = (action: Action) => [
    ...Object.values(targets).flatMap((id) => [() => action(id, null, forms.cancelled()), () => action(id)]),
    ...Object.values(forms).map((form) => () => action(null, form())),
  ];
  async function attack(as: { id: string; org: string } | null) {
    Object.assign(signedIn, as ?? { id: null, org: undefined });
    const own = as && (await db.membership.findFirstOrThrow({ where: { userId: as.id } }));
    for (const [name, action] of Object.entries(actions)) {
      // Sonst hält irgendwann nur noch die Grenze für Massenanfragen auf
      resetRateLimits();
      const before = await contents(as?.id);
      await Promise.all(attempts(action).map(succeeds));
      expect(await contents(as?.id), `${name} hat eine fremde Organisation verändert`).toBe(before);
    }
    // Hätte sich der Angreifer unterwegs selbst ausgesperrt, bewiese der Rest nichts
    if (own) expect(await db.membership.findUnique({ where: { id: own.id } })).toEqual(own);
  }

  it("findet die Aktionen der App", () => {
    expect(files.length).toBeGreaterThan(7);
    expect(Object.values(actions).every((a) => typeof a === "function")).toBe(true);
  });

  it("lässt ohne Anmeldung nichts verändern", () => attack(null), 60_000);

  it("lässt Inhaber einer anderen Organisation nichts verändern, auch nicht mit deren Kennung im Cookie", async () => {
    await attack({ id: stranger.hosts[0].id, org: victim.org.id });
  }, 60_000);

  it("lässt Mitglieder nur ändern, was ihnen gehört", async () => {
    await attack({ id: victim.hosts[1].id, org: victim.org.id });
  }, 60_000);

  it("lässt die Inhaberin alles ändern, die Versuche oben hätten also gewirkt", async () => {
    Object.assign(signedIn, { id: victim.hosts[0].id, org: victim.org.id });
    /** Diese passen nur zu einem bestimmten Termin. Alle anderen Aktionen probieren wieder alles durch. */
    const formFor: Record<string, string> = {
      cancelBookingFromDashboard: "cancelled", cancelSeriesFromDashboard: "series", moveBookingFromDashboard: "moved", handOverBooking: "handedOver", restoreBooking: "restored", keepBooking: "kept", keepDeclinedBooking: "declined",
      markNoShow: "past", enterBookingFromDashboard: "entered", settleJob: "job", saveAbsence: "absence", endAbsence: "absence",
    };
    /** Hinterlassen nichts in den Daten der Organisation, es zählt die Rückmeldung */
    const traceless = ["testWebhook", "signOutElsewhere", "switchOrganization", "disconnectZoomAction", "createOrganization"];
    /** Die Anmeldung läuft über Google und Microsoft, Anfragen beantwortet auch ohne Anmeldung, wer den geheimen Link hat, zum Löschen des Kontos braucht es die eigene Adresse, und die Test-Mail gibt es nur für den Betreiber des Servers. */
    const elsewhere = ["connectCalendar", "acceptRequest", "refuseRequest", "deleteOwnAccount", "sendTestMail"];
    // Was etwas löscht, kommt zuletzt, sonst fehlt es den anderen
    const when = (name: string) => (name === "deleteOwnOrganization" ? 2 : /^(delete|remove|revoke|disconnect)/.test(name) ? 1 : 0);
    const names = Object.keys(actions).filter((name) => !elsewhere.includes(name)).sort((a, b) => when(a) - when(b));
    const harmless: string[] = [];
    for (const name of names) {
      resetRateLimits();
      const action = actions[name];
      const before = await contents();
      let ok = false;
      for (const attempt of formFor[name] ? [() => action(null, forms[formFor[name]]())] : attempts(action)) ok = (await succeeds(attempt)) || ok;
      if (!ok || (!traceless.includes(name) && (await contents()) === before)) harmless.push(name);
    }
    expect(harmless).toEqual([]);
  }, 60_000);
});
