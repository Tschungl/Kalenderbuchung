import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { expect, test } from "./support/world";

test.beforeEach(({ world, page }) => world.signIn(page));

type Manifest = { start_url: string; icons: { src: string; sizes: string; purpose?: string }[]; shortcuts: { url: string }[] };

/** Breite und Höhe stehen am Anfang jeder PNG-Datei */
const sizeOf = (png: Buffer) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

test("Das Dashboard lässt sich als App installieren, die Buchungsseiten nicht", async ({ page, world }) => {
  const eventType = await world.eventType();
  await page.goto("/dashboard");
  const answer = await page.request.get((await page.locator("link[rel=manifest]").getAttribute("href"))!);
  expect(answer.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = (await answer.json()) as Manifest;
  const touch = (await page.locator("link[rel=apple-touch-icon]").getAttribute("href"))!;
  for (const { src, sizes } of [...manifest.icons, { src: touch, sizes: "180x180" }]) {
    const icon = await page.request.get(src);
    expect(icon.headers()["content-type"], src).toBe("image/png");
    expect(sizeOf(await icon.body()), src).toBe(sizes);
  }
  // Ohne diese drei bietet Chrome die Installation nicht an oder schneidet das Symbol falsch zu
  expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose ?? ""}`.trim())).toEqual(["192x192", "512x512", "512x512 maskable"]);
  await expect(page.locator("link[rel=icon]")).toHaveCount(1);
  for (const url of [manifest.start_url, ...manifest.shortcuts.map((s) => s.url)]) {
    await page.goto(url);
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }

  for (const path of [`/${world.org.slug}`, `/${world.org.slug}/${eventType.slug}`]) {
    await page.goto(path);
    await expect(page.locator("link[rel=manifest]")).toHaveCount(0);
  }
});

test("Zum Installieren reicht ein Knopf, wenn der Browser es anbietet", async ({ page, isMobile }) => {
  await page.goto("/dashboard");
  if (isMobile) {
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.getByRole("link", { name: "Als App auf den Startbildschirm" }).click();
  } else {
    await page.goto("/dashboard/konto");
  }
  const section = page.getByRole("region", { name: "Als App" });
  await expect(section.getByText("Zum Home-Bildschirm")).toBeVisible();

  await page.evaluate(() => {
    const offer = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(offer, { prompt: async () => void (document.title = `gefragt, eigener Hinweis ${offer.defaultPrevented ? "aus" : "an"}`) });
    window.dispatchEvent(offer);
  });
  await section.getByRole("button", { name: "App installieren" }).click();
  await expect(page).toHaveTitle("gefragt, eigener Hinweis aus");
  // Der Browser nimmt jedes Angebot nur einmal an
  await expect(section.getByText("Zum Home-Bildschirm")).toBeVisible();
});

/** Tab verlassen und nach so vielen Sekunden zurückkehren */
const leaveFor = (page: Page, seconds: number) =>
  page.evaluate((ms) => {
    const show = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const now = Date.now;
    show("hidden");
    Date.now = () => now() + ms;
    show("visible");
    Date.now = now;
  }, seconds * 1000);

test("Nach einer Pause zeigt das Dashboard den neuen Stand, Eingaben bleiben stehen", async ({ page, world }) => {
  await page.goto("/dashboard/konto");
  await page.getByLabel("Name").fill("Noch nicht gespeichert");
  const header = page.getByRole("banner");
  await db.organization.update({ where: { id: world.org.id }, data: { name: "Neuer Firmenname" } });
  let requests = 0;
  page.on("request", (r) => void (r.headers().rsc && requests++));
  await leaveFor(page, 30);
  await leaveFor(page, 90);
  await expect(header.getByText("Neuer Firmenname")).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Noch nicht gespeichert");
  // Ein kurzer Wechsel lädt nichts nach
  expect(requests).toBe(1);
});
