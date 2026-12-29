import { inDays } from "@/test/fixtures";
import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

const link = (mail: string, path: string) => mail.match(new RegExp(`http://localhost:\\d+/${path}[\\w-]+`))![0];

test("Anfrage: Der Termin steht erst, wenn der Gastgeber zusagt", async ({ page, world }) => {
  const type = await world.eventType({ title: "Vor-Ort-Termin", requiresConfirmation: true });
  const [host] = world.hosts;
  const customer = world.address("erika");
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await expect(page.getByText("Wird vom Gastgeber bestätigt")).toBeVisible();
  await chooseDay(page);
  const time = await chooseTime(page);
  await fillContact(page, "Erika Beispiel", customer);
  await page.getByLabel(/Worum geht es/).fill("Aufmaß im Dachgeschoss");
  await page.getByRole("button", { name: "Termin anfragen" }).click();
  await expect(page.getByRole("heading", { name: "Die Anfrage ist gesendet" })).toBeVisible();
  await expect(page.getByText("Sie bekommen eine E-Mail, sobald der Termin bestätigt ist.")).toBeVisible();
  expect(await world.calendar(host)).toEqual([]);

  // Andere bekommen die Zeit nicht mehr angeboten
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await expect(page.locator(".slot-btn", { hasText: time })).toHaveCount(0);

  // Der Gastgeber antwortet über den Link aus der Mail, ohne Anmeldung
  const [received] = await world.mails(customer);
  const answerUrl = link((await world.mails(host.email!))[0], "booking/anfrage/");
  expect(received).not.toContain(answerUrl);
  await page.goto(answerUrl);
  await expect(page.getByText("Aufmaß im Dachgeschoss")).toBeVisible();
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page.getByRole("heading", { name: "Bestätigt" })).toBeVisible();
  await expect(page.getByText("Erika")).toHaveCount(0); // keine Kundendaten mehr unter dem Link
  expect(await world.calendar(host)).toHaveLength(1);
  expect((await world.mails(customer, 2)).at(-1)).toContain("https://meet.google.com/");

  // Beim Verschieben gilt der alte Termin weiter, bis der Gastgeber zustimmt
  const manageUrl = link(received, "booking/");
  await page.goto(`${manageUrl}/verschieben`);
  await chooseDay(page);
  await chooseTime(page);
  await expect(page.getByText("Ihr bisheriger Termin gilt, bis die neue Zeit bestätigt ist.")).toBeVisible();
  await page.getByRole("button", { name: "Neue Zeit anfragen" }).click();
  await expect(page.getByRole("heading", { name: "Die neue Zeit ist angefragt" })).toBeVisible();
  await page.goto(manageUrl);
  await expect(page.getByText(/^Neue Zeit angefragt: /)).toBeVisible();
  await expect(page.getByRole("link", { name: "Termin verschieben" })).toHaveCount(0);
  await page.getByRole("link", { name: "Anfrage ansehen" }).click();
  await page.getByRole("button", { name: "Anfrage zurückziehen" }).click();
  await page.getByRole("button", { name: "Ja, zurückziehen" }).click();
  await expect(page.getByText("Diese Anfrage wurde zurückgezogen.")).toBeVisible();
  await page.getByRole("link", { name: /^Zum Termin am / }).click();
  await expect(page.getByRole("link", { name: "Termin verschieben" })).toBeVisible();
  expect(await world.calendar(host)).toHaveLength(1);
});

test("Anfragen im Dashboard: einschalten, ablehnen, bestätigen", async ({ page, world }) => {
  const type = await world.eventType({ title: "Beratung" });
  const [host] = world.hosts;
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  await page.getByRole("switch", { name: "Jeden Termin erst bestätigen" }).check();
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect((await db.eventType.findUniqueOrThrow({ where: { id: type.id } })).requiresConfirmation).toBe(true);

  const request = (days: number, name: string) =>
    db.booking.create({
      data: {
        organizationId: world.org.id, eventTypeId: type.id, hostId: host.id, status: "PENDING", approvalToken: `antwort-${name}-${world.org.slug}`,
        startTime: inDays(days, "10:00"), endTime: inDays(days, "10:30"), attendees: { create: { name, email: world.address(name.toLowerCase()) } },
      },
    });
  await request(3, "Erika");
  await request(4, "Paul");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Wartet auf deine Bestätigung" })).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Hauptmenü" }).filter({ visible: true });
  await expect(menu.getByRole("link", { name: /Buchungen.*2.*offene Anfragen/ })).toBeVisible();

  await menu.getByRole("link", { name: /Buchungen/ }).click();
  await page.getByRole("link", { name: /^Anfragen/ }).click();
  await expect(page.getByText("angefragt")).toHaveCount(2);
  await page.getByRole("button", { name: "Ablehnen" }).first().click();
  await page.getByLabel(/^Grund/).fill("Da bin ich im Urlaub");
  await page.getByRole("button", { name: "Anfrage ablehnen" }).click();
  await expect(page.getByText("angefragt")).toHaveCount(1);
  expect((await world.mails(world.address("erika")))[0]).toContain("Da bin ich im Urlaub");

  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page.getByText("Keine offenen Anfragen.")).toBeVisible();
  await expect(menu.getByText("offene Anfrage")).toHaveCount(0);
  expect(await world.calendar(host)).toHaveLength(1);
  await page.getByRole("link", { name: "Kommend" }).click();
  await expect(page.getByText("abgelehnt")).toBeVisible();
  await expect(page.getByText("Paul", { exact: true })).toBeVisible();
});
