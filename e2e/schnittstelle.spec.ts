import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { expect, test } from "./support/world";

/** Führt einen Befehl aus der Anleitung so aus, wie er dasteht, nur mit echtem Schlüssel und echter Buchung. */
async function run(page: Page, title: string, key: string, bookingId = "") {
  const box = page.locator("details", { has: page.getByText(title, { exact: true }) });
  await box.locator("summary").click();
  const command = (await box.locator("pre").textContent())!.replace("kb_DEIN_SCHLUESSEL", key).replace("BUCHUNG", bookingId);
  const env = { ...process.env, NO_PROXY: "localhost,127.0.0.1,::1", no_proxy: "localhost,127.0.0.1,::1" };
  return JSON.parse(execFileSync("bash", ["-c", command.replace("curl ", "curl -s ")], { env, encoding: "utf8" })) as { data: { id: string; status: string; cancelReason: string | null }; error?: string };
}

test("Die Befehle aus der Anleitung buchen und sagen wirklich ab", async ({ page, world }) => {
  const eventType = await world.eventType({ title: "Beratung" });
  await world.signIn(page);
  await page.goto("/dashboard/integrationen");
  await page.getByLabel("Neuer Schlüssel").fill("n8n");
  await page.getByRole("button", { name: "Erzeugen" }).click();
  const key = (await page.getByText(/^kb_[\w-]{20,}$/).textContent())!;

  await page.getByRole("link", { name: "Anleitung zur Schnittstelle" }).first().click();
  await expect(page.getByRole("heading", { name: "Schnittstelle", level: 1 })).toBeVisible();
  const booked = await run(page, "Termin buchen", key);
  expect(booked.error).toBeUndefined();
  expect(booked.data).toMatchObject({ status: "CONFIRMED" });
  expect(await db.booking.findUnique({ where: { id: booked.data.id } })).toMatchObject({ eventTypeId: eventType.id, organizationId: world.org.id });
  expect((await run(page, "Absagen", key, booked.data.id)).data).toMatchObject({ id: booked.data.id, status: "CANCELLED", cancelReason: "Krankheit" });
});

test("Ein Schlüssel zum Lesen zeigt Buchungen, kann aber keine anlegen", async ({ page, world }) => {
  await world.eventType({ title: "Beratung" });
  await world.signIn(page);
  await page.goto("/dashboard/integrationen");
  await page.getByLabel("Neuer Schlüssel").fill("Auswertung");
  await page.getByRole("switch", { name: "Darf nur lesen" }).check();
  await page.getByRole("button", { name: "Erzeugen" }).click();
  const key = (await page.getByText(/^kb_[\w-]{20,}$/).textContent())!;
  await expect(page.getByRole("listitem").filter({ hasText: "Auswertung" })).toContainText("nur lesen");

  await page.goto("/dashboard/integrationen/schnittstelle");
  expect((await run(page, "Buchungen lesen", key)).data).toEqual([]);
  expect((await run(page, "Termin buchen", key)).error).toBe("Dieser API-Schlüssel darf nur lesen");
  expect(await db.booking.count({ where: { organizationId: world.org.id } })).toBe(0);
});

test("Ein Schlüssel läuft nach der gewählten Zeit ab", async ({ page, world }) => {
  await world.signIn(page);
  await page.goto("/dashboard/integrationen");
  await page.getByLabel("Neuer Schlüssel").fill("Praktikum");
  await page.getByLabel("Gilt", { exact: true }).selectOption("90 Tage");
  await page.getByRole("button", { name: "Erzeugen" }).click();
  const key = (await page.getByText(/^kb_[\w-]{20,}$/).textContent())!;
  const entry = page.getByRole("listitem").filter({ hasText: "Praktikum" });
  await expect(entry).toContainText("gilt bis");
  await page.goto("/dashboard/integrationen/schnittstelle");
  expect((await run(page, "Buchungen lesen", key)).data).toEqual([]);

  await db.apiKey.updateMany({ where: { organizationId: world.org.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await page.goto("/dashboard/integrationen");
  await expect(entry).toContainText("abgelaufen");
  await page.goto("/dashboard/integrationen/schnittstelle");
  expect((await run(page, "Buchungen lesen", key)).error).toBe("Dieser API-Schlüssel ist abgelaufen");
});

test("Mitglieder lesen die Anleitung, die Beschreibung für Programme braucht keinen Schlüssel", async ({ page, world }) => {
  await world.signIn(page, world.hosts[1]);
  await page.goto("/dashboard/integrationen/schnittstelle");
  const address = (await page.locator("code", { hasText: "openapi.json" }).textContent())!;
  const answer = await page.request.get(address, { headers: { cookie: "" } });
  expect(answer.ok()).toBe(true);
  expect(await answer.json()).toMatchObject({ openapi: expect.stringMatching(/^3\.1/), servers: [{ url: expect.stringMatching(/\/api\/v1$/) }] });
});
