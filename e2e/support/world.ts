import { randomInt } from "node:crypto";
import { expect, test as base, type FrameLocator, type Page } from "@playwright/test";
import type { User } from "@prisma/client";
import { db } from "@/lib/db";
import { hashSessionToken } from "@/lib/security/sessionStore";
import { createFixture, type Fixture } from "@/test/fixtures";
import { MOCK_PORT } from "../../playwright.config";

type CalendarEvent = { id: string; summary: string; start: { dateTime: string }; attendees?: { email: string }[] };

/** Eigene Organisation pro Test: Gastgeber 1 ist Inhaber, alle haben einen simulierten Google-Kalender. */
export type World = Pick<Fixture, "org" | "hosts" | "eventType"> & {
  signIn: (page: Page, host?: User) => Promise<void>;
  /** Mails, die an diese Adresse gingen. Wartet auf die erste. */
  mails: (address: string, count?: number) => Promise<string[]>;
  calendar: (host: User) => Promise<CalendarEvent[]>;
  /** Eine Adresse, die es in keinem anderen Test gibt */
  address: (name: string) => string;
};

const mock = async (path: string) => (await fetch(`http://127.0.0.1:${MOCK_PORT}/_test/${path}`)).json();
const secret = (kind: string, host: User) => `${kind}-${host.id}`;
const IN_30_DAYS = () => new Date(Date.now() + 30 * 86_400_000);

type Options = {
  /** Fehler in der Browser-Konsole, die der Test absichtlich auslöst */
  expectedErrors: RegExp | null;
};

export const test = base.extend<Options & { world: World; visitor: void }>({
  expectedErrors: [null, { option: true }],

  world: async ({ baseURL }, use) => {
    const fixture = await createFixture("e2e", 3);
    for (const host of fixture.hosts) {
      await db.account.create({
        data: {
          userId: host.id,
          type: "oidc",
          provider: "google",
          providerAccountId: host.id,
          access_token: secret("kalender", host),
          refresh_token: secret("kalender", host),
          expires_at: Math.floor(IN_30_DAYS().getTime() / 1000),
          scope: "https://www.googleapis.com/auth/calendar.events",
        },
      });
      await db.session.create({ data: { userId: host.id, sessionToken: hashSessionToken(secret("sitzung", host)), expires: IN_30_DAYS() } });
    }
    await use({
      org: fixture.org,
      hosts: fixture.hosts,
      eventType: fixture.eventType,
      signIn: (page, host = fixture.hosts[0]) =>
        page.context().addCookies([{ name: "authjs.session-token", value: secret("sitzung", host), url: baseURL! }]),
      async mails(address, count = 1) {
        await expect.poll(async () => (await mock(`mails?an=${encodeURIComponent(address)}`)).length, { message: `Mails an ${address}` }).toBeGreaterThanOrEqual(count);
        return mock(`mails?an=${encodeURIComponent(address)}`);
      },
      calendar: (host) => mock(`termine?zugang=${secret("kalender", host)}`),
      address: (name) => `${name}-${fixture.org.slug}@example.com`,
    });
    await fixture.remove();
  },

  /** Jeder Test ist ein anderer Besucher, und keine Seite darf Fehler in die Konsole schreiben. */
  visitor: [
    async ({ context, expectedErrors }, use) => {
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

/** Blättert einen Monat weiter und wählt einen freien Tag. Dort ist sicher genug Vorlauf. */
export async function chooseDay(page: Page | FrameLocator, index = 2) {
  await page.locator(".slot-btn").first().waitFor();
  await page.getByRole("button", { name: "Nächster Monat" }).click();
  await page.locator(".day-btn.is-free").nth(index).click();
}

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
