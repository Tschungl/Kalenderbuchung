import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { ALWAYS, inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

/** Unterwegs bricht die Verbindung gern genau dann ab, wenn jemand auf „Buchen“ tippt. Dabei darf nichts doppelt geschehen. */
test.use({ expectedErrors: /ERR_CONNECTION_RESET|ERR_INTERNET_DISCONNECTED|status of 502/ });

/** Die nächste Anfrage kommt beim Server an, aber die Antwort geht auf dem Weg zurück verloren. Liefert, wie viele es waren. */
async function loseNextAnswer(page: Page, url: RegExp) {
  let sent = 0;
  await page.route(url, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (++sent > 1) return route.continue();
    await route.fetch();
    await route.abort("connectionreset");
  });
  return () => sent;
}

const bookings = (organizationId: string) => db.booking.findMany({ where: { organizationId }, include: { attendees: true }, orderBy: { createdAt: "asc" } });

test("geht die Antwort verloren, versucht es der Browser selbst noch einmal, und es bleibt bei einem Termin", async ({ page, world }) => {
  const type = await world.eventType();
  const customer = world.address("kim");
  const sent = await loseNextAnswer(page, /\/api\/bookings\b/);
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Kim Muster", customer);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  expect(sent()).toBe(2);
  const [booking, ...more] = await bookings(world.org.id);
  expect(more).toEqual([]);
  expect(await world.calendar(world.hosts[0])).toHaveLength(1);
  expect(await world.mails(customer)).toHaveLength(1);

  // Beim Verschieben und Absagen genauso
  const move = await loseNextAnswer(page, /\/reschedule\b/);
  await page.goto(`/booking/${booking.manageToken}/verschieben`);
  await chooseDay(page);
  await chooseTime(page);
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  expect(move()).toBe(2);
  const moved = await bookings(world.org.id);
  expect(moved.map((b) => b.status)).toEqual(["CANCELLED", "CONFIRMED"]);

  const cancel = await loseNextAnswer(page, /\/cancel\b/);
  await page.goto(`/booking/${moved[1].manageToken}`);
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await page.getByRole("button", { name: "Ja, absagen" }).click();
  await expect.poll(cancel).toBe(2);
  await expect(page.getByRole("link", { name: "Neuen Termin buchen" })).toBeVisible();
  // Bestätigt, verschoben, abgesagt: je eine Mail
  expect(await world.mails(customer, 3)).toHaveLength(3);
});

test("im Kurs belegt niemand durch eine Wiederholung zwei Plätze", async ({ page, world }) => {
  const type = await world.eventType({ title: "Yoga", seats: 5, hours: ALWAYS });
  await loseNextAnswer(page, /\/api\/bookings\b/);
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Kim Muster", world.address("kim"));
  await page.getByRole("button", { name: /Platz buchen|Termin buchen/ }).click();
  await expect(page.getByRole("heading", { name: /steht|gebucht|dabei/ })).toBeVisible();
  expect((await bookings(world.org.id)).flatMap((b) => b.attendees)).toHaveLength(1);
});

test("ohne Netz sagt die Seite, dass ein neuer Versuch nichts doppelt bucht", async ({ page, context, world }) => {
  const type = await world.eventType();
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Kim Muster", world.address("kim"));
  await context.setOffline(true);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Doppelt gebucht wird dabei nichts" })).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  expect(await bookings(world.org.id)).toHaveLength(1);
});

test("startet der Server gerade neu, wartet die Seite kurz darauf", async ({ page, world }) => {
  const type = await world.eventType();
  const { manageToken } = await db.booking.create({
    data: { organizationId: world.org.id, eventTypeId: type.id, hostId: world.hosts[0].id, startTime: inDays(9, "10:00"), endTime: inDays(9, "10:30"), attendees: { create: { name: "Kim", email: world.address("kim") } } },
  });
  let sent = 0;
  await page.route(/\/cancel\b/, (route) => (++sent < 3 ? route.fulfill({ status: 502, body: "" }) : route.continue()));
  await page.goto(`/booking/${manageToken}`);
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await page.getByRole("button", { name: "Ja, absagen" }).click();
  await expect.poll(async () => (await db.booking.findUniqueOrThrow({ where: { manageToken } })).status, { timeout: 15_000 }).toBe("CANCELLED");
  expect(sent).toBe(3);
});
