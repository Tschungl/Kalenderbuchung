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
  html = `<!doctype html><title>Praxis</title><h1>Praxis Müller</h1><div data-kalender="${path}"></div>
    <a href="${baseURL}/${path}" data-kalender-popup>Termin im Fenster</a>
    <script src="${baseURL}/embed.js" async></script>
    <script>addEventListener("kalender:booked", (e) => (window.booked = e.detail))</script>`;
  await page.goto(siteUrl());
  const frame = page.frameLocator("iframe").first();
  await chooseDay(frame);
  await chooseTime(frame);
  await fillContact(frame, "Erika Beispiel", world.address("erika"));
  await frame.getByRole("button", { name: "Termin buchen" }).click();
  await expect(frame.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  // Die fremde Seite erfährt von der Buchung
  await expect.poll(() => page.evaluate(() => (window as unknown as { booked?: { start: string } }).booked?.start)).toBeTruthy();

  await page.getByRole("link", { name: "Termin im Fenster" }).click();
  await expect(page.frameLocator("iframe").nth(1).locator(".slot-btn").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("iframe")).toHaveCount(1);
});

test.describe("Schutz", () => {
  test.use({ expectedErrors: /frame-ancestors|X-Frame-Options/ });

  test("Anmeldung und Dashboard lassen sich nicht in fremde Seiten einbauen", async ({ page, baseURL }) => {
    html = `<!doctype html><title>Falle</title><iframe src="${baseURL}/login"></iframe>`;
    await page.goto(siteUrl());
    await expect.poll(() => page.frames().map((f) => f.url()).some((url) => url.startsWith("chrome-error"))).toBe(true);
  });
});
