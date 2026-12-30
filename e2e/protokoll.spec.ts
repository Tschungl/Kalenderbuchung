import { db } from "@/lib/db";
import { inDays } from "@/test/fixtures";
import { expect, test } from "./support/world";

test("Inhaber sehen, wer was geändert hat, und bekommen eine Mail bei neuen Zugängen", async ({ page, world }) => {
  const [anna, ben] = world.hosts;
  const type = await world.eventType({ title: "Beratung" });
  await db.membership.updateMany({ where: { userId: ben.id }, data: { role: "ADMIN" } });
  await world.signIn(page, ben);
  await page.goto(`/dashboard/event-types/${type.id}`);
  await page.getByLabel("Beschreibung").fill("Jetzt mit Beschreibung");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  await page.goto("/dashboard/integrationen");
  await page.getByLabel("Neuer Schlüssel").fill("Webseite");
  await page.getByRole("button", { name: "Erzeugen" }).click();
  await expect(page.getByRole("button", { name: "Schlüssel kopieren" })).toBeVisible();
  const [news] = await world.mails(anna.email!);
  expect(news).toContain(`${ben.name} hat den API-Schlüssel „Webseite“ angelegt`);
  expect((await world.mails(ben.email!))[0]).toContain("Warst du das nicht?");

  await world.signIn(page, anna);
  await page.goto("/dashboard/settings");
  await page.getByRole("link", { name: "Protokoll ansehen" }).click();
  await expect(page.getByRole("heading", { name: "Protokoll" })).toBeVisible();
  const entries = page.getByRole("listitem").filter({ hasText: ben.name! });
  await expect(entries).toHaveText([/hat den API-Schlüssel „Webseite“ angelegt/, /hat den Meeting-Typ „Beratung“ geändert: Beschreibung/]);
  await expect(page.getByRole("heading", { name: /^Heute, / })).toBeVisible();

  await page.getByLabel("Bereich").selectOption("Meeting-Typen");
  await expect(entries).toHaveText([/geändert: Beschreibung/]);
  await page.getByLabel("Person").selectOption(anna.name!);
  await expect(page.getByText("Dazu gibt es keine Einträge.")).toBeVisible();
  await expect(page.getByLabel("Bereich")).toHaveValue("typen");
});

test("Am Termin steht, wer aus dem Team ihn geändert hat", async ({ page, world }) => {
  const [anna, ben, cem] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung" });
  const { booking } = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  await world.signIn(page);
  await page.goto(`/dashboard/bookings/${booking.id}`);
  await expect(page.getByRole("heading", { name: "Kim" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Verlauf" })).toHaveCount(0);

  await page.goto(`/dashboard/bookings/${booking.id}/uebergeben`);
  await page.getByRole("radio", { name: ben.name! }).check();
  await page.getByRole("button", { name: "Termin übergeben" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Der Termin ist übergeben" })).toBeVisible();

  // Vom Protokoll führt ein Link zum Termin
  await page.goto("/dashboard/protokoll");
  await page.getByRole("link", { name: "Termin ansehen" }).click();
  await expect(page).toHaveURL(new RegExp(booking.id));
  await expect(page.getByRole("heading", { name: "Verlauf" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "übergeben" })).toContainText(`${anna.name} hat den Termin am`);

  // Mitglieder sehen den Verlauf ihrer Termine, aber nicht das ganze Protokoll
  await world.signIn(page, cem);
  await page.goto(`/dashboard/bookings/${booking.id}`);
  await expect(page.getByText(`von ${anna.name} an ${ben.name} übergeben`)).toBeVisible();
  await page.goto("/dashboard/settings");
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Protokoll ansehen" })).toHaveCount(0);
  await page.goto("/dashboard/protokoll");
  await expect(page).toHaveURL(/\/dashboard$/);
});
