import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { png } from "@/test/png";
import { chooseDay, chooseTime, expect, fillContact, test, type World } from "./support/world";

test.beforeEach(({ world, page }) => world.signIn(page));

const moreFor = (page: Page, title: string) => page.getByRole("button", { name: `Weitere Aktionen für ${title}` });

/** Buchung über die Buchungsseite, wie ein Kunde */
async function book(page: Page, world: World, slug: string, name: string) {
  await page.goto(`/${world.org.slug}/${slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, name, world.address(name.toLowerCase()));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
}

test("Meeting-Typ anlegen, ändern, kopieren, ausblenden und löschen", async ({ page, world }) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Neuer Meeting-Typ" }).click();
  await page.getByLabel("Titel").fill("Erstgespräch");
  await page.getByText("45 Min.", { exact: true }).click();
  await page.getByText("Telefon", { exact: true }).click();
  await page.getByText("Alle zusammen", { exact: true }).click();
  for (const host of world.hosts) await page.getByRole("checkbox", { name: host.name! }).check();
  await page.getByRole("button", { name: "Meeting-Typ anlegen" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Erstgespräch", { exact: true })).toBeVisible();
  const created = await db.eventType.findFirstOrThrow({ where: { organizationId: world.org.id }, include: { hosts: true } });
  expect(created).toMatchObject({ slug: "erstgespraech", durationMin: 45, locationType: "PHONE", mode: "COLLECTIVE" });
  expect(created.hosts).toHaveLength(3);

  await page.getByRole("link", { name: "Bearbeiten" }).click();
  await page.getByLabel("Titel").fill("Kennenlernen");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect(await db.eventType.findUnique({ where: { id: created.id } })).toMatchObject({ title: "Kennenlernen", slug: "erstgespraech" });

  await page.goto("/dashboard");
  await moreFor(page, "Kennenlernen").click();
  await page.getByRole("button", { name: "Duplizieren" }).click();
  await expect(page).toHaveURL(/\/dashboard\/event-types\/(?!new)/);
  await expect(page.getByLabel("Titel")).toHaveValue("Kennenlernen (Kopie)");

  await page.goto("/dashboard");
  await moreFor(page, "Kennenlernen (Kopie)").click();
  await page.getByRole("button", { name: "Einblenden" }).click();
  await expect(page.getByText("ausgeblendet")).toHaveCount(0);
  await moreFor(page, "Kennenlernen (Kopie)").click();
  await page.getByRole("button", { name: "Löschen" }).click();
  await page.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(moreFor(page, "Kennenlernen (Kopie)")).toHaveCount(0);
  await expect(moreFor(page, "Kennenlernen")).toHaveCount(1);
  expect(await db.eventType.count({ where: { organizationId: world.org.id } })).toBe(1);
});

test("Termin finden und mit Grund absagen", async ({ page, world }) => {
  const type = await world.eventType({ title: "Beratung" });
  await book(page, world, type.slug, "Erika");
  await book(page, world, type.slug, "Konrad");
  await page.goto("/dashboard/bookings");
  await expect(page.getByText("Konrad", { exact: true })).toBeVisible();
  await page.getByRole("searchbox").fill("erika");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Konrad", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Weitere Aktionen/ }).click();
  await page.getByRole("button", { name: "Absagen" }).click();
  await page.getByLabel(/Grund/).fill("Krankheit im Team");
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("abgesagt", { exact: true })).toBeVisible();
  expect((await world.mails(world.address("erika"), 2))[1]).toContain("Krankheit im Team");
  expect(await world.calendar(world.hosts[0])).toHaveLength(1);
});

test("Team: Rolle ändern, einladen, Einladung zurückziehen, Person entfernen", async ({ page, world }) => {
  const [, second, third] = world.hosts;
  await page.goto("/dashboard/team");
  await page.getByLabel(`Rolle von ${second.name}`).selectOption("ADMIN");
  await expect(page.getByText("Rolle geändert")).toBeVisible();
  const role = () => db.membership.findFirst({ where: { userId: second.id }, select: { role: true } });
  expect(await role()).toEqual({ role: "ADMIN" });

  await page.getByLabel("E-Mail").fill(world.address("neu"));
  await page.getByRole("button", { name: "Einladung senden" }).click();
  await expect(page.getByText(world.address("neu"))).toBeVisible();
  await page.getByRole("button", { name: "Zurückziehen" }).click();
  await expect(page.getByText(world.address("neu"))).toHaveCount(0);

  await moreFor(page, third.name!).click();
  await page.getByRole("button", { name: "Aus dem Team entfernen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Entfernen" }).click();
  await expect(moreFor(page, third.name!)).toHaveCount(0);

  // Der letzte Inhaber kann nicht gehen
  await moreFor(page, world.hosts[0].name!).click();
  await page.getByRole("button", { name: "Team verlassen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Team verlassen" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("mindestens einen Inhaber");
});

test("Mitglieder sehen das Team, können aber nichts verwalten", async ({ page, world }) => {
  await world.eventType({ title: "Beratung" });
  await world.signIn(page, world.hosts[1]);
  await page.goto("/dashboard/team");
  await expect(page.getByRole("button", { name: /Weitere Aktionen/ })).toHaveCount(1);
  await expect(page.getByLabel(/Rolle von/)).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByText("Beratung", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Neuer Meeting-Typ" })).toHaveCount(0);
  await page.goto("/dashboard/event-types/new");
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("Gestaltung mit Logo erscheint auf der Buchungsseite", async ({ page, world }) => {
  const type = await world.eventType();
  await page.goto("/dashboard/gestaltung");
  await page.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png(300, 120) });
  await expect(page.getByAltText("Aktuelles Logo")).toBeVisible();
  await page.getByRole("button", { name: "Violett" }).click();
  await page.getByLabel("Überschrift").fill("Schön, dass Sie da sind");
  await page.getByText("Du (persönlich)").click();
  await page.getByRole("button", { name: "Gestaltung speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();

  await page.goto(`/${world.org.slug}`);
  await expect(page.getByRole("heading", { name: "Schön, dass Sie da sind" })).toBeVisible();
  const logo = page.locator('img[src*="/api/logo/"]').first();
  await expect(logo).toBeVisible();
  expect(await logo.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([256, 256]);
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await expect(page.getByLabel("Zeiten in deiner Zeitzone")).toBeVisible();

  await page.goto("/dashboard/gestaltung");
  await page.getByRole("button", { name: "Entfernen" }).click();
  await page.getByRole("button", { name: "Gestaltung speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect(await db.organizationLogo.count({ where: { organizationId: world.org.id } })).toBe(0);
});

test("Einstellungen: Impressum, Erinnerungen und Verfügbarkeit bleiben gespeichert", async ({ page, world }) => {
  await world.eventType();
  await page.goto("/dashboard/settings");
  await page.getByLabel("Impressum").fill("https://example.com/impressum");
  await page.getByLabel("Datenschutz", { exact: false }).fill("https://example.com/datenschutz");
  const legal = page.locator("form", { has: page.getByLabel("Impressum") });
  await legal.getByRole("button", { name: "Speichern" }).click();
  await expect(legal.getByRole("status")).toBeVisible();
  await page.getByText("2 Tage", { exact: true }).click();
  const reminders = page.locator("form", { hasText: "Wie lange vorher?" });
  await reminders.getByRole("button", { name: "Speichern" }).click();
  await expect(reminders.getByRole("status")).toBeVisible();
  expect((await db.organization.findUniqueOrThrow({ where: { id: world.org.id } })).reminderOffsetsMin).toContain(2880);

  await page.goto(`/${world.org.slug}`);
  await expect(page.getByRole("link", { name: "Impressum" })).toHaveAttribute("href", "https://example.com/impressum");

  await page.goto("/dashboard/availability");
  await page.locator('input[name="notifyBookings"]').click({ force: true });
  await page.getByRole("button", { name: "Speichern", exact: true }).last().click();
  await expect(page.getByRole("status").first()).toBeVisible();
  await page.reload();
  expect(await db.user.findUnique({ where: { id: world.hosts[0].id }, select: { notifyBookings: true } })).toEqual({ notifyBookings: false });
});
