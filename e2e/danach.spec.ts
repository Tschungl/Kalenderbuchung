import { NO_FOLLOW_UP } from "@/lib/followUp";
import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

const NOTE = "Der Eingang ist im Hof, Türcode 4711.\nAnfahrt: https://www.firma.example/anfahrt";
const MESSAGE = { ...NO_FOLLOW_UP, enabled: true, afterMin: 60, subject: "Danke für Ihren Besuch", text: "schön, dass Sie da waren.", linkLabel: "Bewertung schreiben", linkUrl: "https://www.firma.example/bewerten" };
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

test("Hinweise, Weiterleitung und Nachricht nach dem Termin lassen sich einrichten", async ({ page, world }) => {
  const type = await world.eventType();
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  const section = page.getByRole("region", { name: "Nach der Buchung" });
  await section.getByLabel("Hinweise zum Termin").fill(NOTE);
  await section.getByLabel("Danach weiterleiten").fill("https://www.firma.example/danke");
  await expect(section.getByLabel("Betreff")).toBeHidden();
  await section.getByRole("switch", { name: "Nachricht nach dem Termin" }).check();
  await expect(section.getByRole("radio", { name: /Nur wer zustimmt/ })).toBeChecked();
  await section.getByLabel("Wann").selectOption("Nach 3 Tagen");
  await section.getByLabel("Betreff").fill("Danke");
  await section.getByLabel("Text", { exact: true }).fill("Bis zum nächsten Mal");
  const save = page.getByRole("button", { name: "Änderungen speichern" });

  // Ein Knopf braucht beides
  await section.getByLabel("Beschriftung des Knopfs").fill("Bewerten");
  await save.click();
  await expect(section.getByLabel("Link hinter dem Knopf")).toBeFocused();
  await section.getByLabel("Link hinter dem Knopf").fill("https://www.firma.example/bewerten");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  const saved = () => db.eventType.findUniqueOrThrow({ where: { id: type.id } });
  expect(await saved()).toMatchObject({
    customerNote: NOTE,
    redirectUrl: "https://www.firma.example/danke",
    followUp: { enabled: true, afterMin: 4320, subject: "Danke", text: "Bis zum nächsten Mal", linkLabel: "Bewerten", linkUrl: "https://www.firma.example/bewerten", askFirst: true },
  });

  // Ausgeschaltet bleibt der Text erhalten
  await page.reload();
  await expect(section.getByLabel("Betreff")).toHaveValue("Danke");
  await section.getByRole("switch", { name: "Nachricht nach dem Termin" }).uncheck();
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect(await saved()).toMatchObject({ followUp: { enabled: false, subject: "Danke", linkLabel: "Bewerten" } });
});

test("Kunden sehen Hinweise nach der Buchung und bekommen nur mit Zustimmung eine Nachricht", async ({ page, world }) => {
  const type = await world.eventType({ customerNote: NOTE, followUp: MESSAGE });
  const [erika, max] = [world.address("erika"), world.address("max")];
  const source = await (await page.request.get(`/${world.org.slug}/${type.slug}`)).text();
  expect(source).not.toContain("4711");
  expect(source).not.toContain("schön, dass Sie da waren");

  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", erika);
  const consent = page.getByRole("checkbox", { name: `${world.org.name} darf mir nach dem Termin einmal eine E-Mail schicken` });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await expect(page.getByText("Türcode 4711")).toBeVisible();
  await expect(page.getByRole("link", { name: "https://www.firma.example/anfahrt" })).toHaveAttribute("href", "https://www.firma.example/anfahrt");
  expect((await world.mails(erika))[0]).toContain("Türcode 4711");
  await page.getByRole("link", { name: "Termin verschieben oder absagen" }).click();
  await expect(page.getByText("Türcode 4711")).toBeVisible();
  await expect(page.getByText(`Nach dem Termin bekommen Sie einmal eine E-Mail von ${world.org.name}.`)).toBeVisible();

  // Max stimmt nicht zu
  await world.book(page, type.slug, "max", new Date(Date.now() + 40 * 86_400_000 - (Date.now() % 86_400_000) + 9 * 3_600_000));
  await db.booking.updateMany({ where: { organizationId: world.org.id }, data: { startTime: minutesAgo(100), endTime: minutesAgo(70) } });
  await world.runBackground();
  await world.runBackground();
  const [, thanks, ...more] = await world.mails(erika, 2);
  expect(more).toEqual([]);
  expect(thanks).toContain("Danke_für_Ihren_Besuch");
  expect(await world.mails(max)).toHaveLength(1);
  await page.reload();
  await expect(page.getByText("Dieser Termin hat schon stattgefunden.")).toBeVisible();
  await expect(page.getByText("Türcode 4711")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Doch keine E-Mail bekommen" })).toHaveCount(0);
});

test("Die Zustimmung lässt sich zurücknehmen", async ({ page, world }) => {
  const type = await world.eventType({ followUp: MESSAGE });
  await page.goto(`/${world.org.slug}/${type.slug}?lang=en`);
  await page.locator(".slot-btn").first().waitFor();
  await page.getByRole("button", { name: "Next month" }).click();
  await page.locator(".day-btn.is-free").nth(2).click();
  await chooseTime(page);
  await page.getByLabel("Name", { exact: true }).fill("Erika Beispiel");
  await page.getByLabel("Email", { exact: true }).fill(world.address("erika"));
  await page.getByRole("checkbox", { name: `${world.org.name} may send me one email after the appointment` }).check();
  await page.getByRole("button", { name: "Book appointment" }).click();
  await page.getByRole("link", { name: "Reschedule or cancel" }).click();
  await page.getByRole("button", { name: "Don’t send me this email" }).click();
  await expect(page.getByRole("status").filter({ hasText: "you won’t receive an email" })).toBeVisible();
  expect(await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } })).toMatchObject({ followUpAllowed: false });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Beratung" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Don’t send me this email" })).toHaveCount(0);
});

test("Nach der Buchung geht es auf der Seite des Gastgebers weiter, auch nach einer Anfrage", async ({ page, world }) => {
  await page.route("https://www.firma.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Vielen Dank</h1>" }));
  for (const requiresConfirmation of [false, true]) {
    const type = await world.eventType({ redirectUrl: "https://www.firma.example/danke", requiresConfirmation });
    await page.goto(`/${world.org.slug}/${type.slug}`);
    await chooseDay(page, requiresConfirmation ? 3 : 2);
    await chooseTime(page);
    await fillContact(page, "Erika Beispiel", world.address("erika"));
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await page.getByRole("button", { name: requiresConfirmation ? "Termin anfragen" : "Termin buchen" }).click();
    await expect(page.getByRole("heading", { name: "Vielen Dank" })).toBeVisible();
    expect(page.url()).toBe("https://www.firma.example/danke");
  }
});

test("Wer nicht erschienen ist, lässt sich vermerken und wieder zurücknehmen", async ({ page, world }) => {
  const type = await world.eventType();
  const { booking, email } = await world.book(page, type.slug, "erika", new Date(Date.now() + 40 * 86_400_000 - (Date.now() % 86_400_000) + 9 * 3_600_000));
  await world.signIn(page);
  const menu = page.getByRole("button", { name: /Weitere Aktionen: Beratung mit erika/ });
  await page.goto("/dashboard/bookings");
  await menu.click();
  await expect(page.getByRole("button", { name: "Nicht erschienen" })).toHaveCount(0);

  await db.booking.update({ where: { id: booking.id }, data: { startTime: minutesAgo(100), endTime: minutesAgo(70) } });
  await page.goto("/dashboard/bookings?zeit=vergangen");
  await menu.click();
  await page.getByRole("button", { name: "Nicht erschienen" }).click();
  await expect(page.getByText("nicht erschienen", { exact: true })).toBeVisible();
  // Erst jetzt, sonst verschickt die Hintergrundarbeit eines anderen Tests die Nachricht vor dem Vermerk
  await db.eventType.update({ where: { id: type.id }, data: { followUp: { ...MESSAGE, askFirst: false } } });
  await world.runBackground();
  expect(await world.mails(email)).toHaveLength(1);

  await page.getByRole("button", { name: /Details/ }).or(page.locator("summary", { hasText: "Details" })).first().click();
  await page.getByRole("link", { name: "Alle Termine mit erika" }).click();
  await expect(page.getByText("Einmal nicht erschienen")).toBeVisible();
  await page.goto("/dashboard/statistik");
  await expect(page.getByText("100 % der Termine, die schon waren")).toBeVisible();

  await page.goto("/dashboard/bookings?zeit=vergangen");
  await menu.click();
  await page.getByRole("button", { name: "War doch da" }).click();
  await expect(page.getByText("nicht erschienen", { exact: true })).toHaveCount(0);
  expect((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).noShowAt).toBeNull();
  await world.runBackground();
  expect(await world.mails(email, 2)).toHaveLength(2);
});
