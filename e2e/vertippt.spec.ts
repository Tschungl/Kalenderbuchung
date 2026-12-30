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
  const type = await world.eventType({ negotiation: { enabled: true, extendedStart: "05:00", extendedEnd: "22:00", approval: "outside" } });
  const email = `erika-${world.org.slug}@outlok.de`;
  await page.goto(`/${world.org.slug}/${type.slug}?name=Erika&email=${email}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await page.getByLabel("Wann passt es Ihnen?").fill("Nächste Woche vormittags");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await page.getByRole("button", { name: "Nein, so absenden" }).click();
  await expect(page.getByRole("log", { name: "Gespräch" }).getByText("Diese Zeiten sind frei:")).toBeVisible();
  expect(await db.negotiation.findMany({ where: { eventTypeId: type.id }, select: { customerEmail: true } })).toEqual([{ customerEmail: email }]);
});

test("Einladung ins Team: Die Frage kommt, bevor Fremde den Link bekommen", async ({ page, world }) => {
  await world.signIn(page);
  await page.goto("/dashboard/team");
  await page.getByLabel("E-Mail", { exact: true }).fill(`neu-${world.org.slug}@gmial.com`);
  await page.getByRole("button", { name: "Einladung senden" }).click();
  const question = page.getByRole("group", { name: `Meintest du diese E-Mail-Adresse? neu-${world.org.slug}@gmail.com` });
  await expect(question).toBeFocused();
  const invited = () => db.invitation.findMany({ where: { organizationId: world.org.id }, select: { email: true } });
  expect(await invited()).toEqual([]);
  await question.getByRole("button", { name: "Ja, ändern und absenden" }).click();
  await expect.poll(invited).toEqual([{ email: `neu-${world.org.slug}@gmail.com` }]);
  await expect(question).toHaveCount(0);
});

test("Termin eintragen: Was im Feld steht, gilt", async ({ page, world }) => {
  const type = await world.eventType();
  await world.signIn(page);
  await page.goto("/dashboard/bookings/neu");
  await chooseDay(page);
  await chooseTime(page);
  await page.getByLabel("Name", { exact: true }).fill("Karla Kunde");
  const email = page.getByLabel("E-Mail (optional)");
  await email.fill(`karla-${world.org.slug}@firma.con`);
  // Die Frage öffnet sich unter dem Mauszeiger. Der zweite Klick zählt nicht als Antwort.
  await page.getByRole("button", { name: "Termin eintragen" }).dblclick();
  await expect(page.getByRole("group", { name: "Meintest du diese E-Mail-Adresse?" })).toBeVisible();
  // Während die Frage da steht, sagt der Kunde am Telefon die richtige Adresse
  await email.fill(`karla-${world.org.slug}@example.com`);
  await page.getByRole("button", { name: "Nein, so absenden" }).click();
  await expect(page.getByRole("status").filter({ hasText: "im Kalender" })).toBeVisible();
  expect(await db.attendee.findMany({ where: { booking: { eventTypeId: type.id } }, select: { email: true } })).toEqual([{ email: `karla-${world.org.slug}@example.com` }]);
});
