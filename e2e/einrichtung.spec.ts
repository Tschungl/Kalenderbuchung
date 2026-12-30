import { execFile } from "node:child_process";
import { db } from "@/lib/db";
import { expect, loginAs, test } from "./support/world";

/** Ruft pruefen.mjs so auf, wie es auf dem Server geschieht */
const check = (port: string, ...args: string[]) =>
  new Promise<{ status: number; text: string }>((resolve) => {
    const env = { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV, AUTH_SECRET: process.env.AUTH_SECRET, PORT: port, NO_COLOR: "1" };
    execFile(process.execPath, ["pruefen.mjs", ...args], { env }, (error, stdout, stderr) =>
      resolve({ status: error ? Number(error.code) : 0, text: `${stdout}${stderr}`.replace(/\s+/g, " ") }),
    );
  });

test("die Einrichtungsprüfung probiert alles aus und verschickt eine Test-Mail", async ({ world, baseURL }) => {
  const address = world.address("betreiber");
  const { text, status } = await check(new URL(baseURL!).port, "--mail", address);
  expect(text).toContain("✓ Datenbank");
  expect(text).toContain(`✓ Google Zugangsdaten stimmen. Autorisierte Weiterleitungs-URI bei Google: ${baseURL}/api/auth/callback/google`);
  expect(text).toContain("✓ Microsoft");
  expect(text).toContain("✓ KI-Assistent");
  expect(text).toContain(`✓ E-Mail Test-Mail an ${address}`);
  // Die Testumgebung schaltet den Minutentakt ab und stößt die Arbeit von außen an
  expect(text).toContain("Hintergrund");
  expect(text).not.toContain("✗");
  expect(status).toBe(0);
  expect(await world.mails(address)).toEqual([expect.stringContaining("Der Mailversand funktioniert")]);
});

test("Fehler beim Aufruf erklärt die Prüfung in einem Satz", async ({ baseURL }) => {
  const port = new URL(baseURL!).port;
  expect(await check("9")).toEqual({ status: 1, text: expect.stringContaining("Die App antwortet nicht auf Port 9") });
  expect((await check(port, "--mail", "kein-at-zeichen")).text).toContain("keine gültige E-Mail-Adresse");
  expect((await check(port, "--hilfe")).text).toContain("Aufruf: node pruefen.mjs");
});

test("ohne den Schlüssel des Servers verrät die Prüfung nichts", async ({ request }) => {
  expect((await request.post("/api/setup")).status()).toBe(401);
  expect((await request.post("/api/setup", { headers: { authorization: "Bearer falsch" } })).status()).toBe(401);
  const echo = await request.get("/api/setup?echo=erfunden");
  expect(echo.status()).toBe(401);
  expect(await echo.text()).not.toContain("visitor");
});

test("wer nicht auf der Liste steht, braucht eine Einladung", async ({ page, world }) => {
  // Der Testserver erlaubt neue Organisationen nur für example.com (SIGNUP_ALLOWED)
  const email = `fremd-${world.org.slug}@anderswo.example`;
  await loginAs(page, { sub: `sub-${email}`, email, name: "Frida Fremd" });
  const login = async () => {
    await page.getByRole("button", { name: /Google/ }).click();
    await expect(page.getByRole("heading", { name: "Hier geht es nur mit Einladung weiter" })).toBeVisible();
  };
  await page.goto("/login");
  await login();
  await page.getByRole("button", { name: "Anderes Konto verwenden" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await login();
  await expect(page.getByRole("button", { name: "Anlegen" })).toBeHidden();
  expect(await db.membership.count({ where: { user: { email } } })).toBe(0);

  const invitation = await db.invitation.create({ data: { organizationId: world.org.id, email: world.address("frida"), role: "MEMBER", expiresAt: new Date(Date.now() + 86_400_000) } });
  await page.goto(`/invite/${invitation.token}`);
  await page.getByRole("button", { name: /annehmen/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  // Auch im Team darf sie keine weitere Organisation anlegen
  await page.goto("/dashboard/settings");
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Weitere Organisation" })).toBeHidden();
  await db.user.deleteMany({ where: { email } });
});
