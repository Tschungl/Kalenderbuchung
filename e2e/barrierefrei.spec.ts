import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { inDays } from "@/test/fixtures";
import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, test, type World } from "./support/world";

const ALL_RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Prüft die Seite nach WCAG 2.2 AA und darauf, dass nichts seitlich übersteht. */
async function check(page: Page, name: string, onlyColors = false) {
  const axe = new AxeBuilder({ page });
  const { violations } = await (onlyColors ? axe.withRules(["color-contrast"]) : axe.withTags(ALL_RULES)).analyze();
  const found = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join("\n    ")}`);
  expect.soft(found, `${name}: Barrierefreiheit`).toEqual([]);
  const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(tooWide, `${name}: seitlich scrollbar`).toBeLessThanOrEqual(0);
}

async function fill(world: World) {
  const type = await world.eventType({ title: "Beratung", description: "Wir besprechen Ihr Anliegen.", maxGuests: 2 });
  await world.eventType({ title: "Teamgespräch", mode: "COLLECTIVE" });
  const booking = await db.booking.create({
    data: {
      organizationId: world.org.id,
      eventTypeId: type.id,
      hostId: world.hosts[0].id,
      startTime: inDays(3, "10:00"),
      endTime: inDays(3, "10:30"),
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      notes: "Fragen zum Umbau",
      attendees: { create: { name: "Erika Beispiel", email: world.address("erika") } },
    },
  });
  return { type, booking };
}

test("Kundenseiten", async ({ page, world }) => {
  const { type, booking } = await fill(world);
  for (const path of ["/", "/login", `/${world.org.slug}`, `/booking/${booking.manageToken}`]) {
    await page.goto(path);
    await check(page, path);
  }
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await check(page, "Zeit auswählen");
  await chooseTime(page);
  await page.getByRole("button", { name: "Kollegen einladen" }).click();
  await check(page, "Kontaktdaten");
});

test.describe("Adresse ohne Seite", () => {
  test.use({ expectedErrors: /404/ });

  test("Fehlerseite", async ({ page }) => {
    await page.goto("/gibt-es-nicht");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, "404");
  });
});

const DASHBOARD = ["", "/bookings", "/availability", "/verhandlungen", "/statistik", "/team", "/gestaltung", "/integrationen", "/settings", "/event-types/new", "/event-types/…"];

for (const colorScheme of ["light", "dark"] as const) {
  // Der Dunkelmodus ändert nur die Farben
  const dark = colorScheme === "dark";
  test.describe(dark ? "dunkel" : "hell", () => {
    test.use({ colorScheme });

    for (const path of DASHBOARD) {
      test(`/dashboard${path}`, async ({ page, world }) => {
        const { type } = await fill(world);
        await world.signIn(page);
        await page.goto(`/dashboard${path.replace("…", type.id)}`);
        await check(page, path, dark);
      });
    }

    test("Menü und Rückfrage", async ({ page, world }) => {
      await fill(world);
      await world.signIn(page);
      await page.goto("/dashboard");
      await page.getByRole("button", { name: "Weitere Aktionen für Beratung" }).click();
      await check(page, "Menü", dark);
      await page.getByRole("button", { name: "Löschen" }).click();
      await check(page, "Rückfrage", dark);
    });
  });
}
