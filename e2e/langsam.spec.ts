import { db } from "@/lib/db";
import { expect, loginAs, openBeforeScripts, test } from "./support/world";

/** Bei langsamer Verbindung ist eine Seite zu sehen, bevor ihre Skripte geladen sind. Was dann schon eingegeben wird, zählt. */

test("früh angehakte Kalender bleiben angehakt", async ({ page, world }) => {
  await world.signIn(page);
  const finish = await openBeforeScripts(page, "/dashboard/availability");
  const card = page.getByRole("region", { name: "Kalender", exact: true });
  await card.getByLabel("Team").check();
  await page.getByLabel("Sonntag", { exact: true }).uncheck();
  await finish();
  await card.getByLabel("Geburtstage").check();
  await expect(card.getByLabel("Team")).toBeChecked();
  await card.getByRole("button", { name: "Kalender speichern" }).click();
  await expect(card.getByRole("status")).toContainText("Kalender gespeichert");
  expect((await db.account.findFirstOrThrow({ where: { userId: world.hosts[0].id } })).busyCalendars).toHaveLength(3);

  await expect(page.getByLabel("Sonntag, Beginn 1")).toHaveCount(0);
  await page.getByRole("button", { name: "Verfügbarkeit speichern" }).click();
  const days = async () => Object.keys((await db.schedule.findUniqueOrThrow({ where: { userId: world.hosts[0].id } })).weekly as object);
  await expect.poll(days).toEqual(["1", "2", "3", "4", "5", "6"]);
});

test("früh ausgefüllte Felder eines Meeting-Typs werden gespeichert", async ({ page, world }) => {
  const [, second] = world.hosts;
  await world.signIn(page);
  const finish = await openBeforeScripts(page, "/dashboard/event-types/new");
  await page.getByLabel("Titel").fill("Früh getippt");
  await page.getByText("Telefon", { exact: true }).click();
  await page.getByRole("radio", { name: second.name! }).check();
  await page.getByLabel("Frühestens buchbar", { exact: true }).fill("3");
  await page.getByLabel("Frühestens buchbar, Einheit").selectOption("1440");
  await finish();
  // Erst eine weitere Änderung zeichnet das ganze Formular neu
  await page.getByText("45 Min.", { exact: true }).click();
  await expect(page.getByLabel("Titel")).toHaveValue("Früh getippt");
  await page.getByRole("button", { name: "Meeting-Typ anlegen" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(await db.eventType.findFirstOrThrow({ where: { organizationId: world.org.id }, include: { hosts: true } })).toMatchObject({
    title: "Früh getippt", durationMin: 45, locationType: "PHONE", minNoticeMin: 3 * 1440, hosts: [{ userId: second.id }],
  });
});

test("eine früh getippte Antwort im Chat lässt sich senden", async ({ page, world }) => {
  const type = await world.eventType({ negotiation: { enabled: true } });
  const chat = await db.negotiation.create({
    data: { organizationId: world.org.id, eventTypeId: type.id, customerName: "Kim", customerEmail: world.address("kim"), timeZone: "Europe/Berlin" },
  });
  const finish = await openBeforeScripts(page, `/verhandlung/${chat.token}`);
  await page.getByLabel("Ihre Antwort").fill("Nächste Woche");
  await finish();
  await page.getByRole("button", { name: "Senden" }).click();
  await expect(page.getByRole("log").getByText("Diese Zeiten sind frei:")).toBeVisible();
});

test("ein weiterer Kalender lässt sich verbinden, noch bevor die Skripte da sind", async ({ page, world }) => {
  const second = { sub: `zweit-${world.org.slug}`, email: world.address("zweit"), name: "Zweitkonto" };
  await world.signIn(page);
  await loginAs(page, second);
  const finish = await openBeforeScripts(page, "/dashboard/availability");
  await page.getByRole("button", { name: "Weiteren Google Kalender verbinden" }).click();
  const added = page.getByRole("region", { name: second.email });
  await expect(added.getByLabel(/Mein Kalender/)).toBeVisible();
  await finish();
  await expect(added.getByLabel(/Mein Kalender/)).toBeChecked();
});
