import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

test("Vertippte E-Mail-Adresse: Das Formular fragt vor dem Buchen nach", async ({ page, world }) => {
  const type = await world.eventType();
  const booked = () => db.attendee.findMany({ where: { booking: { eventTypeId: type.id } }, select: { email: true } });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", `erika-${world.org.slug}@gmial.com`);
  const book = page.getByRole("button", { name: "Termin buchen" });
  await book.click();
  const question = page.getByRole("group", { name: `Meinten Sie diese E-Mail-Adresse? erika-${world.org.slug}@gmail.com` });
  await expect(question).toBeFocused();
  await expect(book).toHaveCount(0);

  // Die Eingabetaste in einem Feld ist keine Antwort
  await page.getByLabel("Name", { exact: true }).press("Enter");
  await expect(question).toBeVisible();
  // Wer die Adresse selbst ändert, bekommt den Knopf zurück
  await page.getByLabel("E-Mail", { exact: true }).fill(`erika-${world.org.slug}@gmai.com`);
  await expect(question).toHaveCount(0);
  await book.click();
  expect(await booked()).toEqual([]);

  await question.getByRole("button", { name: "Ja, ändern und absenden" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  expect(await booked()).toEqual([{ email: `erika-${world.org.slug}@gmail.com` }]);
});

test("Sieht eine richtige Adresse nur vertippt aus, bleibt sie, wie sie ist", async ({ page, world }) => {
  const type = await world.eventType({ negotiation: { enabled: true, extendedStart: "05:00", extendedEnd: "22:00" } });
  const email = `erika-${world.org.slug}@outlok.de`;
  await page.goto(`/${world.org.slug}/${type.slug}?name=Erika&email=${email}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await page.getByLabel("Wann passt es Ihnen?").fill("Nächste Woche vormittags");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await page.getByRole("button", { name: "Nein, so absenden" }).click();
  await expect(page.getByRole("log", { name: "Gespräch" }).getByText("Diese Zeiten sind frei:")).toBeVisible();
  expect(await db.negotiation.findMany({ where: { eventTypeId: type.id }, select: { customerEmail: true } })).toEqual([{ customerEmail: email }]);
});
