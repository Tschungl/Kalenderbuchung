import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { hashSessionToken } from "@/lib/security/sessionStore";
import { inDays } from "@/test/fixtures";
import { expect, test, type World } from "./support/world";

/** Bestätigter Termin beim Gastgeber mit dieser Nummer, 0 = Inhaber */
async function booked(world: World, eventTypeId: string, days: number, name: string, host = 0) {
  return db.booking.create({
    data: {
      organizationId: world.org.id,
      eventTypeId,
      hostId: world.hosts[host].id,
      startTime: inDays(days, "10:00"),
      endTime: inDays(days, "10:30"),
      notes: `Nachricht von ${name}`,
      attendees: { create: { name, email: world.address(name.split(" ")[0].toLowerCase()) } },
    },
  });
}

/** Klickt auf „Löschen“ und bestätigt die Rückfrage, `text` wird vorher eingetippt */
async function confirmDelete(page: Page, label: string, text?: string) {
  await page.getByRole("button", { name: label }).click();
  const dialog = page.getByRole("dialog");
  if (text !== undefined) await dialog.getByRole("textbox").fill(text);
  await dialog.getByRole("button", { name: "Endgültig löschen" }).click();
}

test("Kunde finden, Auskunft geben und Daten löschen", async ({ page, world, isMobile }) => {
  const { id } = await world.eventType();
  const past = await booked(world, id, -20, "Erika Beispiel");
  const upcoming = await booked(world, id, 5, "Erika Beispiel");
  await booked(world, id, -3, "Konrad Muster");
  await world.signIn(page);
  await page.goto("/dashboard");
  if (isMobile) await page.getByRole("button", { name: "Mehr" }).last().click();
  await page.getByRole("link", { name: "Kunden", exact: true }).last().click();
  await expect(page.getByRole("link", { name: /Konrad Muster/ })).toBeVisible();
  await page.getByRole("searchbox").fill("erika");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("link", { name: /Konrad Muster/ })).toHaveCount(0);
  await page.getByRole("link", { name: /Erika Beispiel/ }).click();
  await expect(page.getByRole("heading", { name: "Erika Beispiel" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Kommende Termine" })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Auskunft laden" }).click()]);
  const report = await readFile(await download.path(), "utf8");
  expect(report).toContain(world.address("erika"));
  expect(report).toContain("Nachricht von Erika Beispiel");
  expect(report).not.toContain("Konrad");

  await confirmDelete(page, "Daten löschen");
  await expect(page.getByRole("alert").filter({ hasText: "Ein Termin mit dieser Person steht noch an" })).toBeVisible();
  await db.booking.update({ where: { id: upcoming.id }, data: { status: "CANCELLED" } });
  await page.reload();
  await confirmDelete(page, "Daten löschen");
  await expect(page.getByRole("status").filter({ hasText: "Die Daten sind gelöscht" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Konrad Muster/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Erika Beispiel/ })).toHaveCount(0);
  expect(await db.booking.findUniqueOrThrow({ where: { id: past.id }, include: { attendees: true } })).toMatchObject({ notes: null, attendees: [], status: "CONFIRMED" });
});

test("Aufbewahrungsfrist festlegen und Mitgliedern nur eigene Kunden zeigen", async ({ page, browser, world }) => {
  const { id } = await world.eventType();
  await booked(world, id, -200, "Erika Beispiel");
  await booked(world, id, -10, "Konrad Muster", 1);
  await world.signIn(page);
  await page.goto("/dashboard/settings");
  const section = page.locator("section#datenschutz");
  await section.getByLabel("Nach einem Termin automatisch löschen").selectOption("6");
  await section.getByText("Mitglieder sehen nur ihre eigenen Termine und Kunden").click();
  await section.getByRole("button", { name: "Speichern" }).click();
  await expect(section.getByRole("status")).toContainText("Die Kundendaten aus einem Termin werden ab");
  await page.reload();
  await expect(section.getByRole("combobox")).toHaveValue("6");

  const context = await browser.newContext();
  const colleague = await context.newPage();
  await world.signIn(colleague, world.hosts[1]);
  await colleague.goto("/dashboard/kunden");
  await expect(colleague.getByRole("link", { name: /Konrad Muster/ })).toBeVisible();
  await expect(colleague.getByRole("link", { name: /Erika Beispiel/ })).toHaveCount(0);
  await colleague.getByRole("link", { name: /Konrad Muster/ }).click();
  await expect(colleague.getByRole("heading", { name: "Konrad Muster" })).toBeVisible();
  await expect(colleague.getByRole("button", { name: "Daten löschen" })).toHaveCount(0);
  await context.close();
});

test("Eigener Name, andere Geräte abmelden und Zugang löschen", async ({ page, world }) => {
  const colleague = world.hosts[1];
  await db.session.create({ data: { userId: colleague.id, sessionToken: hashSessionToken(`altes-handy-${colleague.id}`), expires: new Date(Date.now() + 86_400_000) } });
  await world.signIn(page, colleague);
  await page.goto("/dashboard/konto");
  await page.getByLabel("Name").fill("Bea Kollegin");
  await page.getByRole("region", { name: "Profil" }).getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect((await db.user.findUniqueOrThrow({ where: { id: colleague.id } })).name).toBe("Bea Kollegin");

  await expect(page.getByText("Du bist auf 2 Geräten")).toBeVisible();
  await page.getByRole("button", { name: "Alle anderen abmelden" }).click();
  await expect(page.getByText("Du bist nur hier angemeldet.")).toBeVisible();
  expect(await db.session.count({ where: { userId: colleague.id } })).toBe(1);

  await confirmDelete(page, "Zugang löschen", "falsch@example.com");
  await expect(page.getByText("Die E-Mail-Adresse stimmt nicht.")).toBeVisible();
  await page.getByRole("dialog").getByRole("textbox").fill(colleague.email!);
  await page.getByRole("dialog").getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(page.getByText("Dein Zugang ist gelöscht.")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  expect(await db.user.count({ where: { id: colleague.id } })).toBe(0);
  expect(await db.membership.count({ where: { organizationId: world.org.id } })).toBe(2);
});

test("Organisation löschen und danach den eigenen Zugang", async ({ page, world }) => {
  const [owner] = world.hosts;
  const { slug } = await world.eventType();
  await world.signIn(page);
  await page.goto("/dashboard/settings");
  await confirmDelete(page, "Organisation löschen", "Falscher Name");
  await expect(page.getByText("Der Name stimmt nicht.")).toBeVisible();
  await page.getByRole("dialog").getByRole("textbox").fill(world.org.name);
  await page.getByRole("dialog").getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  expect(await db.organization.count({ where: { id: world.org.id } })).toBe(0);
  expect((await page.request.get(`/${world.org.slug}/${slug}`)).status()).toBe(404);

  await confirmDelete(page, "Zugang löschen", owner.email!);
  await expect(page.getByText("Dein Zugang ist gelöscht.")).toBeVisible();
  expect(await db.user.count({ where: { id: owner.id } })).toBe(0);
});
