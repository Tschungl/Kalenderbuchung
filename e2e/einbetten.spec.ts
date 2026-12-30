import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

/** Eine fremde Webseite auf einer anderen Adresse */
let site: Server;
let html = "";
test.beforeAll(async () => {
  site = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html));
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
});
test.afterAll(() => site.close());
const siteUrl = () => `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;

test("Buchungsseite läuft eingebettet und als Fenster in einer fremden Webseite", async ({ page, world, baseURL }) => {
  const { slug } = await world.eventType();
  const path = `${world.org.slug}/${slug}`;
  html = `<!doctype html><title>Praxis</title><h1>Praxis Müller</h1><div data-kalender="${path}" data-kalender-name="Erika Müller" data-kalender-email="erika@example.com"></div>
    <a href="${baseURL}/${path}?name=Konrad" data-kalender-popup>Termin im Fenster</a>
    <script src="${baseURL}/embed.js" async></script>
    <script>addEventListener("kalender:booked", (e) => (window.booked = e.detail))</script>`;
  await page.goto(siteUrl());
  const frame = page.frameLocator("iframe").first();
  await chooseDay(frame);
  await chooseTime(frame);
  await expect(frame.getByLabel("Name", { exact: true })).toHaveValue("Erika Müller");
  await expect(frame.getByLabel("E-Mail", { exact: true })).toHaveValue("erika@example.com");
  await fillContact(frame, "Erika Beispiel", world.address("erika"));
  await frame.getByRole("button", { name: "Termin buchen" }).click();
  await expect(frame.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  // Die fremde Seite erfährt von der Buchung
  await expect.poll(() => page.evaluate(() => (window as unknown as { booked?: { start: string } }).booked?.start)).toBeTruthy();

  await page.getByRole("link", { name: "Termin im Fenster" }).press("Enter"); // der Rahmen darüber kann noch wachsen
  const popup = page.frameLocator("iframe").nth(1);
  await chooseTime(popup);
  await expect(popup.getByLabel("Name", { exact: true })).toHaveValue("Konrad");
  // Die Taste geht an die eingebettete Seite, das Fenster schließt trotzdem
  await popup.getByLabel("Name", { exact: true }).press("Escape");
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Termin im Fenster" })).toBeFocused();
});

test("Wer außen herum schon weiterschreibt, behält dort die Tastatur", async ({ page, world, baseURL }) => {
  const { slug } = await world.eventType();
  html = `<!doctype html><title>Praxis</title><label>Suche <input></label><div data-kalender="${world.org.slug}/${slug}"></div><script src="${baseURL}/embed.js" async></script>`;
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/api\/bookings\b/, async (route) => {
    await waiting;
    await route.continue();
  });
  await page.goto(siteUrl());
  const frame = page.frameLocator("iframe").first();
  await chooseDay(frame);
  await chooseTime(frame);
  await fillContact(frame, "Erika Beispiel", world.address("erika"));
  await frame.getByRole("button", { name: "Termin buchen" }).click();
  const search = page.getByLabel("Suche");
  await search.focus();
  await page.keyboard.type("Öffnungs");
  answer();
  await expect(frame.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await frame.locator("html").evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.keyboard.type("zeiten");
  await expect(search).toHaveValue("Öffnungszeiten");
});

test("Auf der englischen Fassung einer Webseite spricht die Buchungsseite Englisch", async ({ page, world, baseURL }) => {
  const { slug } = await world.eventType({ title: "Consulting" });
  const path = `${world.org.slug}/${slug}`;
  html = `<!doctype html><html lang="en"><title>Practice</title><div data-kalender="${path}" data-kalender-lang="en"></div>
    <a href="${baseURL}/${path}" data-kalender-popup data-kalender-lang="en">Book now</a><script src="${baseURL}/embed.js" async></script></html>`;
  await page.goto(siteUrl());
  await expect(page.frameLocator('iframe[title="Book an appointment"]').getByRole("heading", { name: "Choose a time" })).toBeVisible();
  await page.getByRole("link", { name: "Book now" }).press("Enter"); // der Rahmen darüber kann noch wachsen
  const dialog = page.getByRole("dialog", { name: "Book an appointment" });
  await expect(dialog.frameLocator("iframe").getByRole("heading", { name: "Choose a time" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

test("Nach der Buchung geht es im ganzen Fenster auf der Seite des Gastgebers weiter", async ({ page, world, baseURL }) => {
  const { slug } = await world.eventType({ redirectUrl: "https://www.firma.example/danke?von=termin" });
  await page.route("https://www.firma.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Vielen Dank</h1>" }));
  html = `<!doctype html><title>Praxis</title><div data-kalender="${world.org.slug}/${slug}"></div><script src="${baseURL}/embed.js" async></script>`;
  await page.goto(siteUrl());
  const frame = page.frameLocator("iframe").first();
  await chooseDay(frame);
  await chooseTime(frame);
  await fillContact(frame, "Erika Beispiel", world.address("erika"));
  await frame.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Vielen Dank" })).toBeVisible();
  // Angaben des Kunden stehen nicht in der Adresse
  expect(page.url()).toBe("https://www.firma.example/danke?von=termin");
});

test.describe("Schutz", () => {
  test.use({ expectedErrors: /frame-ancestors|X-Frame-Options/ });

  test("Anmeldung und Dashboard lassen sich nicht in fremde Seiten einbauen", async ({ page, baseURL }) => {
    html = `<!doctype html><title>Falle</title><iframe src="${baseURL}/login"></iframe>`;
    await page.goto(siteUrl());
    await expect.poll(() => page.frames().map((f) => f.url()).some((url) => url.startsWith("chrome-error"))).toBe(true);
  });
});
