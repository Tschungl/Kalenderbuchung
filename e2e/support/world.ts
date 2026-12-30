import { randomInt } from "node:crypto";
import { expect, test as base, type CDPSession, type FrameLocator, type Page } from "@playwright/test";
import type { Booking, User } from "@prisma/client";
import { db } from "@/lib/db";
import { freeSolution } from "@/lib/security/botCheck";
import { hashSessionToken } from "@/lib/security/sessionStore";
import { createFixture, type Fixture } from "@/test/fixtures";
import { CRON_SECRET, MOCK_PORT } from "../../playwright.config";

type CalendarEvent = { id: string; calendar: string; summary?: string; description?: string; subject?: string; start: { dateTime: string }; attendees?: { email: string }[] };

/** Eigene Organisation pro Test: Gastgeber 1 ist Inhaber, alle haben einen simulierten Google-Kalender. */
export type World = Pick<Fixture, "org" | "hosts" | "eventType"> & {
  signIn: (page: Page, host?: User) => Promise<void>;
  /** Macht eine Person zum Betreiber des Servers und liefert ihre neue Adresse (OPERATOR_EMAILS in playwright.config.ts) */
  operate: (host: User) => Promise<string>;
  /** Bucht einen Termin über die Schnittstelle der Buchungsseite */
  book: (page: Page, slug: string, name: string, start: Date) => Promise<{ email: string; booking: Booking }>;
  /** Mails, die an diese Adresse gingen. Wartet auf die erste. */
  mails: (address: string, count?: number) => Promise<string[]>;
  /** Termine in allen Kalendern dieser Person oder, mit einer Kennung wie bei loginAs, eines weiteren Kontos */
  calendar: (host: User | string) => Promise<CalendarEvent[]>;
  /** Verschiebt einen Termin im Kalender dieser Person, wie sie es selbst täte. Ohne Zeit löscht sie ihn. */
  changeCalendar: (host: User | string, eventId: string, start?: Date) => Promise<void>;
  /** Der Eingeladene sagt den Termin in seinem eigenen Kalender ab */
  declineInCalendar: (host: User | string, eventId: string, email: string) => Promise<void>;
  /** Lässt die App in die Kalender dieser Organisation sehen, als wäre der letzte Blick lange her */
  syncCalendars: () => Promise<void>;
  /** Stößt die Hintergrundarbeit an, z.B. Erinnerungen */
  runBackground: () => Promise<void>;
  /** Eine Adresse, die es in keinem anderen Test gibt */
  address: (name: string) => string;
};

const mock = async (path: string) => (await fetch(`http://127.0.0.1:${MOCK_PORT}/_test/${path}`)).json();
const secret = (kind: string, id: string) => `${kind}-${id}`;
const access = (host: User | string) => secret("kalender", typeof host === "string" ? host : host.id);
const IN_30_DAYS = () => new Date(Date.now() + 30 * 86_400_000);
/** Inhalt des Cookies, mit dem diese Person angemeldet ist */
export const sessionOf = (host: User) => secret("sitzung", host.id);

/** Gibt einer Person einen simulierten Kalender und meldet sie an */
export async function equip(host: User) {
  const token = secret("kalender", host.id);
  await db.account.updateMany({ where: { userId: host.id }, data: { access_token: token, refresh_token: token, expires_at: Math.floor(IN_30_DAYS().getTime() / 1000) } });
  await db.session.create({ data: { userId: host.id, sessionToken: hashSessionToken(sessionOf(host)), expires: IN_30_DAYS() } });
}

type Options = {
  /** Fehler in der Browser-Konsole, die der Test absichtlich auslöst */
  expectedErrors: RegExp | null;
};

export const test = base.extend<Options & { world: World; visitor: void }>({
  expectedErrors: [null, { option: true }],

  world: async ({ baseURL }, use, { parallelIndex }) => {
    const fixture = await createFixture("e2e", 3);
    await Promise.all(fixture.hosts.map(equip));
    const address = (name: string) => `${name}-${fixture.org.slug}@example.com`;
    const runBackground = async () => {
      const answer = await fetch(`${baseURL}/api/cron/reminders`, { method: "POST", headers: { authorization: `Bearer ${CRON_SECRET}` } });
      expect(answer.status).toBe(200);
    };
    await use({
      org: fixture.org,
      hosts: fixture.hosts,
      eventType: fixture.eventType,
      signIn: (page, host = fixture.hosts[0]) =>
        page.context().addCookies([{ name: "authjs.session-token", value: sessionOf(host), url: baseURL! }]),
      async operate(host) {
        const email = `betreiber-${parallelIndex}@example.com`;
        // Von einem abgebrochenen Testlauf kann noch jemand mit dieser Adresse da sein
        await db.user.deleteMany({ where: { email } });
        await db.user.update({ where: { id: host.id }, data: { email, emailVerified: new Date() } });
        return email;
      },
      async book(page, slug, name, start) {
        const email = address(name.toLowerCase());
        const data = { org: fixture.org.slug, event: slug, start: start.toISOString(), name, email, timeZone: "Europe/Berlin", proof: freeSolution() };
        const answer = await page.request.post("/api/bookings", { data });
        expect(answer.ok(), await answer.text()).toBe(true);
        return { email, booking: await db.booking.findFirstOrThrow({ where: { organizationId: fixture.org.id, attendees: { some: { email } } } }) };
      },
      async mails(address, count = 1) {
        await expect.poll(async () => (await mock(`mails?an=${encodeURIComponent(address)}`)).length, { message: `Mails an ${address}` }).toBeGreaterThanOrEqual(count);
        return mock(`mails?an=${encodeURIComponent(address)}`);
      },
      calendar: (host) => mock(`termine?zugang=${access(host)}`),
      changeCalendar: (host, eventId, start) => mock(`aendern?${new URLSearchParams({ zugang: access(host), termin: eventId, ...(start && { beginn: start.toISOString() }) })}`),
      declineInCalendar: (host, eventId, email) => mock(`absagen?${new URLSearchParams({ zugang: access(host), termin: eventId, email })}`),
      async syncCalendars() {
        await db.booking.updateMany({ where: { organizationId: fixture.org.id }, data: { calendarCheckedAt: null } });
        await runBackground();
      },
      runBackground,
      address,
    });
    await fixture.remove();
  },

  /** Jeder Test ist ein anderer Besucher, und keine Seite darf Fehler in die Konsole schreiben. */
  visitor: [
    async ({ context, expectedErrors, world }, use) => {
      // Mit `world` als Voraussetzung zählen nur Fehler, bevor die Testdaten gelöscht werden. Danach lädt die letzte Seite vielleicht noch etwas nach.
      void world;
      // Eigene Adresse, sonst greift der Schutz vor Massenanfragen
      await context.setExtraHTTPHeaders({ "x-forwarded-for": `45.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` });
      const problems: string[] = [];
      const note = (text: string) => {
        if (!expectedErrors?.test(text)) problems.push(text);
      };
      context.on("console", (message) => {
        if (["error", "warning"].includes(message.type())) note(`${message.text()} (${message.location().url})`);
      });
      context.on("weberror", (error) => note(String(error.error())));
      await use();
      expect(problems, "Fehler in der Browser-Konsole").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export type Person = { sub: string; email: string; name: string; /** Erlaubt den Zugriff auf den Kalender nicht */ noCalendar?: boolean; /** Setzt bei Google nur das Häkchen zum Lesen */ onlyRead?: boolean };

const loginPages = new WeakMap<Page, CDPSession>();

/**
 * Ersetzt die Anmeldeseite von Google oder Microsoft: schickt sofort mit dieser Person zurück (ohne: Abbruch).
 * `page.route` genügt dafür nicht. Wer klickt, bevor die Skripte geladen sind, kommt über eine Weiterleitung dorthin,
 * und Weiterleitungen fängt Playwright nicht ab: Der Test landete dann beim echten Google.
 */
export async function loginAs(page: Page, person: Person | null) {
  await loginPages.get(page)?.detach();
  const browser = await page.context().newCDPSession(page);
  loginPages.set(page, browser);
  browser.on("Fetch.requestPaused", ({ requestId, request }) => {
    const asked = new URL(request.url).searchParams;
    const back = new URL(asked.get("redirect_uri")!);
    if (person) back.searchParams.set("code", Buffer.from(JSON.stringify(person)).toString("base64url"));
    else back.searchParams.set("error", "access_denied");
    const state = asked.get("state");
    if (state) back.searchParams.set("state", state);
    void browser.send("Fetch.fulfillRequest", { requestId, responseCode: 302, responseHeaders: [{ name: "location", value: back.href }] });
  });
  const pages = ["https://accounts.google.com/o/oauth2/*", "https://login.microsoftonline.com/common/oauth2/*"];
  await browser.send("Fetch.enable", { patterns: pages.map((urlPattern) => ({ urlPattern })) });
}

/** Blättert einen Monat weiter und wählt einen freien Tag. Dort ist sicher genug Vorlauf. */
export async function chooseDay(page: Page | FrameLocator, index = 2) {
  await page.locator(".slot-btn").first().waitFor();
  await page.getByRole("button", { name: "Nächster Monat" }).click();
  await page.locator(".day-btn.is-free").nth(index).click();
}

/** Der gewählte Tag, z.B. „Freitag, 8. Januar“. Die Zahl allein ist nicht eindeutig: Hinten stehen schon Tage des nächsten Monats. */
export const chosenDay = async (page: Page) => (await page.locator(".day-btn.is-selected").getAttribute("aria-label"))!.replace(/, [^,]*$/, "");
/** Der Knopf für einen Tag im Kalender, benannt wie bei `chosenDay` */
export const dayButton = (page: Page, day: string) => page.locator(`.day-btn[aria-label^="${day},"]`);

/** Klickt eine Uhrzeit an, ohne Angabe die erste. Liefert die Zeit, z.B. „09:15“. */
export async function chooseTime(page: Page | FrameLocator, time?: string) {
  const slot = time ? page.locator(".slot-btn", { hasText: time }).first() : page.locator(".slot-btn").first();
  const label = (await slot.textContent())!.trim();
  await slot.click();
  return label;
}

export async function fillContact(page: Page | FrameLocator, name: string, email: string) {
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("E-Mail", { exact: true }).fill(email);
}

/**
 * Öffnet die Seite wie bei sehr langsamer Verbindung: Der Inhalt steht schon da, die Skripte noch nicht.
 * Das Ergebnis lässt sie laden und wartet, bis die Seite ganz fertig ist.
 */
export async function openBeforeScripts(page: Page, path: string) {
  let load = () => {};
  const waiting = new Promise<void>((resolve) => (load = resolve));
  const scripts = /\/_next\/static\/.*\.js/;
  await page.route(scripts, async (route) => {
    await waiting;
    await route.continue();
  });
  await page.goto(path, { waitUntil: "commit" });
  return async () => {
    load();
    await page.waitForLoadState("networkidle");
    await page.unroute(scripts);
  };
}
