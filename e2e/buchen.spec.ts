import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

test("Kunde bucht, verschiebt und sagt ab", async ({ page, world }) => {
  const type = await world.eventType({ title: "Erstgespräch", maxGuests: 2 });
  const [host] = world.hosts;
  const [customer, colleague] = [world.address("erika"), world.address("kollege")];

  await page.goto(`/${world.org.slug}`);
  await page.getByRole("link", { name: /Erstgespräch/ }).click();
  await chooseDay(page);
  const time = await chooseTime(page);
  await expect(page.locator(".booking-stub")).toContainText(time);
  await fillContact(page, "Erika Beispiel", customer);
  await page.getByLabel(/Worum geht es/).fill("Fragen zum Umbau");
  await page.getByRole("button", { name: "Kollegen einladen" }).click();
  await page.getByLabel("E-Mail Kollege 1").fill(colleague);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();

  const [event] = await world.calendar(host);
  expect(event.attendees?.map((a) => a.email)).toEqual(expect.arrayContaining([customer, colleague]));
  const [confirmation] = await world.mails(customer);
  expect(confirmation).toContain("https://meet.google.com/");
  await world.mails(colleague);
  expect((await world.mails(host.email!))[0]).toContain("Fragen zum Umbau");

  // Verschieben über den Link aus der Mail. Auch Zeiten, die den alten Termin überlappen, sind möglich.
  const manageUrl = confirmation.match(/http:\/\/localhost:\d+\/booking\/[\w-]+/)![0];
  await page.goto(manageUrl);
  await page.getByRole("link", { name: "Termin verschieben" }).click();
  await chooseDay(page);
  await expect(page.locator(".slot-btn", { hasText: time })).toHaveCount(0);
  await chooseTime(page);
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  await expect.poll(async () => (await world.calendar(host)).map((e) => e.id !== event.id)).toEqual([true]);

  // Der alte Link führt zum neuen Termin
  await page.goto(manageUrl);
  await page.getByRole("link", { name: "Zum neuen Termin" }).click();
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await page.getByLabel(/Grund/).fill("Leider verhindert");
  await page.getByRole("button", { name: "Ja, absagen" }).click();
  await expect(page.getByText("Grund: Leider verhindert")).toBeVisible();
  await expect.poll(() => world.calendar(host)).toEqual([]);
  expect((await world.mails(colleague, 3)).at(-1)).toContain("abgesagt");
  await page.getByRole("link", { name: "Neuen Termin buchen" }).click();
  await expect(page).toHaveURL(new RegExp(`/${world.org.slug}/${type.slug}$`));
});

test.describe("gleichzeitig", () => {
  test.use({ expectedErrors: /409/ });

  test("wer zu spät kommt, wählt eine andere Zeit und behält seine Seite", async ({ page, context, world }) => {
    const type = await world.eventType();
    const url = `/${world.org.slug}/${type.slug}`;
    const faster = await context.newPage();
    await Promise.all([page.goto(url), faster.goto(url)]);
    await Promise.all([chooseDay(page), chooseDay(faster)]);
    const time = await chooseTime(page);
    await chooseTime(faster, time);
    await fillContact(faster, "Schnell", world.address("schnell"));
    await faster.getByRole("button", { name: "Termin buchen" }).click();
    await expect(faster.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();

    await fillContact(page, "Langsam", world.address("langsam"));
    await page.getByRole("button", { name: "Termin buchen" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "nicht mehr frei" })).toBeVisible();
    await page.getByRole("button", { name: "Freie Zeiten neu laden" }).click();
    await expect(page.locator(".slot-btn", { hasText: time })).toHaveCount(0);
    await chooseTime(page);
    await fillContact(page, "Langsam", world.address("langsam"));
    await page.getByRole("button", { name: "Termin buchen" }).click();
    await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
    expect(await world.calendar(world.hosts[0])).toHaveLength(2);
  });
});

test("Teamtermin landet bei allen Gastgebern", async ({ page, world }) => {
  const type = await world.eventType({ title: "Teamgespräch", mode: "COLLECTIVE" });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  const [event] = await world.calendar(world.hosts[0]);
  expect(event.attendees?.map((a) => a.email)).toEqual(expect.arrayContaining(world.hosts.slice(1).map((h) => h.email)));
});

for (const timezoneId of ["America/New_York", "Asia/Tokyo"]) {
  test.describe(`Besucher in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("sieht alles in der eigenen Zeitzone und kann sie wechseln", async ({ page, world }) => {
      const type = await world.eventType();
      await page.goto(`/${world.org.slug}/${type.slug}`);
      const zones = page.getByLabel("Zeiten in Ihrer Zeitzone");
      await expect(zones).toHaveValue(timezoneId);
      await chooseDay(page);
      const day = await page.locator(".day-btn.is-selected").textContent();
      const time = await chooseTime(page, "12:00");
      await expect(page.locator(".booking-stub")).toContainText(time);
      // Zurück: Monat und Tag stehen noch
      await page.getByRole("button", { name: "Andere Zeit wählen" }).click();
      await expect(page.locator(".day-btn.is-selected")).toHaveText(day!);
      await zones.focus();
      await zones.selectOption("Europe/Berlin");
      await chooseTime(page);
      await fillContact(page, "Erika Beispiel", world.address("erika"));
      await page.getByRole("button", { name: "Termin buchen" }).click();
      await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
      expect((await world.mails(world.address("erika")))[0]).toMatch(/\d\d:\d\d MEZ|\d\d:\d\d MESZ/);
    });
  });
}
