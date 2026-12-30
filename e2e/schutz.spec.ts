import { db } from "@/lib/db";
import { inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

/** Schutz vor Bots und Massenbuchungen. Dass normale Kunden davon nichts merken, prüfen alle anderen Tests, in denen jemand bucht. */
test.use({ expectedErrors: /status of 403/ });

test("ohne Bot-Prüfung bucht niemand, und die Meldung sagt, wie es weitergeht", async ({ page, world }) => {
  const type = await world.eventType();
  const data = { org: world.org.slug, event: type.slug, start: inDays(9, "10:00").toISOString(), name: "Bot", email: world.address("bot"), timeZone: "Europe/Berlin" };
  expect((await page.request.post("/api/bookings", { data })).status()).toBe(403);
  expect((await page.request.post("/api/negotiations", { data: { ...data, message: "Hallo" } })).status()).toBe(403);

  // Geht die Aufgabe beim Kunden schief, klappt es beim nächsten Versuch
  await page.route("**/api/check", (route) => route.fulfill({ json: { task: "kaputt.0.x.y" } }));
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Kim Muster", world.address("kim"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await page.unroute("**/api/check");
  await expect(page.getByRole("alert").filter({ hasText: "Sicherheitsprüfung" })).toBeVisible();
  expect(await db.booking.count({ where: { organizationId: world.org.id } })).toBe(0);
  await expect(async () => {
    await page.getByRole("button", { name: "Termin buchen" }).click();
    await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible({ timeout: 3_000 });
  }).toPass();
});

test("die Obergrenze für offene Termine lässt sich einstellen und gilt auf der Buchungsseite", async ({ page, world }) => {
  const type = await world.eventType();
  await world.signIn(page);
  await page.goto("/dashboard/settings");
  const limit = page.getByLabel("Offene Termine je E-Mail-Adresse");
  await expect(limit).toHaveValue("5");
  await limit.selectOption("Höchstens 1");
  await page.locator("form", { has: limit }).getByRole("button", { name: "Speichern" }).click();
  await expect.poll(async () => (await db.organization.findUniqueOrThrow({ where: { id: world.org.id } })).maxOpenPerCustomer).toBe(1);

  const { email } = await world.book(page, type.slug, "Kim", inDays(3, "10:00"));
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Kim Muster", email);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "höchstens ein offener Termin" })).toBeVisible();
  expect(await db.booking.count({ where: { organizationId: world.org.id } })).toBe(1);
});
