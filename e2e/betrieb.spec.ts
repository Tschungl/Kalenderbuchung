import { db } from "@/lib/db";
import { inDays } from "@/test/fixtures";
import { expect, test } from "./support/world";

test("wer den Server betreibt, sieht ob alles läuft und wer die App nutzt", async ({ page, world }, { project }) => {
  const [, operator] = world.hosts;
  const email = await world.operate(operator);
  const name = `Praxis ${world.org.slug}`;
  await db.organization.update({ where: { id: world.org.id }, data: { name } });
  const type = await world.eventType();
  await world.book(page, type.slug, "Geheimkunde", inDays(3, "09:00"));

  await world.signIn(page, operator);
  await page.goto("/dashboard");
  if (project.name === "handy") await page.getByRole("button", { name: "Mehr" }).click();
  await page.getByRole("link", { name: "Betrieb" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Betrieb" })).toBeVisible();

  // Drei Mitglieder, eine Buchung in den letzten 30 Tagen, aber kein Kunde
  const cells = page.getByRole("row").filter({ hasText: name }).getByRole("cell");
  await expect(cells.nth(1)).toHaveText("3");
  await expect(cells.nth(2)).toHaveText("1");
  await expect(page.getByText("Geheimkunde")).toHaveCount(0);

  // Zuerst nur, was ohne andere Server geht
  const checks = page.getByRole("listitem");
  await expect(checks.filter({ hasText: "Datenbank" })).toContainText("In Ordnung");
  await expect(checks.filter({ hasText: "Google" })).toHaveCount(0);
  await page.getByRole("link", { name: "Auch alle Zugänge prüfen" }).click();
  await expect(checks.filter({ hasText: "Google" })).toContainText("Zugangsdaten stimmen");

  await page.getByRole("button", { name: "Test-Mail an mich" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Test-Mail an ${email}` })).toBeVisible();
  expect(await world.mails(email)).toContainEqual(expect.stringContaining("Der Mailversand funktioniert"));
});

test.describe("Ohne Eintrag in OPERATOR_EMAILS", () => {
  test.use({ expectedErrors: /404/ });

  test("gibt es die Seite nicht", async ({ page, world }) => {
    await world.signIn(page);
    await page.goto("/dashboard");
    await expect(page.locator('a[href="/dashboard/betrieb"]')).toHaveCount(0);
    expect((await page.goto("/dashboard/betrieb"))!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Betrieb" })).toHaveCount(0);
  });
});
