import { db } from "@/lib/db";
import { createFixture, inDays } from "@/test/fixtures";
import { expect, test } from "./support/world";

/** Links aus alten Mails, Lesezeichen und Einladungen: Niemand soll vor einer Seite stehen, die nicht weiterhilft. */

test("Ein Link ohne Meeting-Typ führt zu allem, was es bei der Organisation gibt", async ({ page, world }) => {
  const type = await world.eventType({ title: "Beratung" });
  const paused = await world.eventType({ title: "Messe", active: false });
  const note = page.getByRole("status").filter({ hasText: "Unter diesem Link ist kein Termin zu finden." });
  for (const slug of ["umbenannt", paused.slug]) {
    await page.goto(`/${world.org.slug}/${slug}?name=Erika%20Beispiel`);
    await expect(note).toBeVisible();
    await expect(page.getByRole("link", { name: /Messe/ })).toHaveCount(0);
  }
  // Weiter geht es wie sonst auch, der Name aus dem Link kommt mit
  await page.getByRole("link", { name: /Beratung/ }).click();
  await expect(page).toHaveURL(new RegExp(`/${type.slug}\\?name=Erika`));
  await expect(page.getByRole("heading", { name: "Beratung" })).toBeVisible();
  await page.goto(`/${world.org.slug}`);
  await expect(page.getByRole("link", { name: /Beratung/ })).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("Nach dem Umbenennen führen alte Links zur neuen Adresse", async ({ page, world }) => {
  const type = await world.eventType({ title: "Beratung" });
  const old = `/${world.org.slug}/${type.slug}`;
  const slug = `neu-${world.org.slug}`;
  await world.signIn(page);
  await page.goto("/dashboard/settings");
  await page.getByLabel("Adresse der Buchungsseite").fill(slug);
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  await page.goto(`/dashboard/event-types/${type.id}`);
  await page.getByLabel("Adresse", { exact: true }).fill("Erstgespräch");
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();

  await page.goto(`${old}?name=Erika`);
  await expect(page).toHaveURL(new RegExp(`/${slug}/erstgespraech\\?name=Erika$`));
  await expect(page.getByRole("heading", { name: "Beratung" })).toBeVisible();
  // Vom Visitenkarten-Foto abgetippt, mit dem Punkt vom Satzende
  await page.goto(`/${slug.toUpperCase()}/Erstgespräch.`);
  await expect(page).toHaveURL(new RegExp(`/${slug}/erstgespraech$`));
  await page.goto(`/${world.org.slug}`);
  await expect(page).toHaveURL(new RegExp(`/${slug}$`));
  // Eingebettet auf einer Webseite, die niemand angepasst hat, und in einer Seite, die noch offen war
  expect((await page.goto(`/embed${old}`))!.status()).toBe(200);
  await expect(page.locator(".slot-btn").first()).toBeVisible();
  await world.book(page, type.slug, "Erika", inDays(3, "09:00"));
});

test("Unter einer eigenen Domain ist nur die eigene Organisation zu sehen", async ({ page, request, world }) => {
  const customDomain = `${world.org.slug}.firma.example`;
  await db.organization.update({ where: { id: world.org.id }, data: { customDomain, domainVerifiedAt: new Date() } });
  const type = await world.eventType({ title: "Kennenlernen" });
  await db.eventType.update({ where: { id: type.id }, data: { slug: "onboarding" } });
  const { booking } = await world.book(page, "onboarding", "Erika", inDays(3, "09:00"));
  const ask = async (path: string, host = customDomain) => {
    const answer = await request.get(path, { headers: { "x-forwarded-host": host, "x-forwarded-proto": "https" }, maxRedirects: 0 });
    return { status: answer.status(), location: answer.headers().location, text: await answer.text() };
  };
  // Ein Meeting-Typ darf heißen wie eine Seite der App
  for (const path of ["/", "/onboarding", `/booking/${booking.manageToken}`]) expect(await ask(path), path).toMatchObject({ status: 200, text: expect.stringContaining("Kennenlernen") });
  expect(await ask("/umbenannt?lang=de")).toMatchObject({ status: 307, location: "/?lang=de&weg=1" });
  expect((await ask("/?weg=1")).text).toContain("Unter diesem Link ist kein Termin zu finden.");
  expect((await ask("/apple-touch-icon.png")).status).toBe(404);
  const app = new URL((await ask("/dashboard")).location);
  expect(app.pathname).toBe("/dashboard");

  // Mit der eigenen Domain eines anderen klappt es nicht: Dessen Kunden sähen sonst fremde Inhalte unter seinem Namen
  const stranger = await createFixture("fremd");
  const strangeDomain = `${stranger.org.slug}.firma.example`;
  await db.organization.update({ where: { id: stranger.org.id }, data: { customDomain: strangeDomain, domainVerifiedAt: new Date() } });
  expect((await ask("/", strangeDomain)).status).toBe(200);
  for (const path of [`/booking/${booking.manageToken}`, `/booking/${booking.manageToken}/verschieben`, `/embed/${world.org.slug}/onboarding`]) {
    expect(await ask(path, strangeDomain), path).toMatchObject({ status: 307, location: `${app.origin}${path}` });
  }
  for (const path of [`/site/${customDomain}`, `/site/${customDomain}/onboarding`, `/${world.org.slug}/onboarding`]) expect((await ask(path, strangeDomain)).status, path).toBe(404);
  await stranger.remove();
});

test.describe("Ohne Organisation", () => {
  test.use({ expectedErrors: /404/ });

  test("bleibt es bei „Diese Seite gibt es nicht“", async ({ page, world }) => {
    for (const path of ["/gibt-es-nicht", "/gibt-es-nicht/beratung", `/${world.org.slug}/beratung/mehr`]) {
      expect((await page.goto(path))!.status(), path).toBe(404);
      await expect(page.getByRole("heading", { name: "Diese Seite gibt es nicht" })).toBeVisible();
    }
  });

  test("Im Dashboard führt eine gelöschte Seite zurück zur Übersicht", async ({ page, world }) => {
    await world.signIn(page);
    expect((await page.goto("/dashboard/bookings/geloescht"))!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Hier ist nichts zu finden" })).toBeVisible();
    // Die Navigation steht noch da
    await expect(page.getByRole("link", { name: "Buchungen" }).first()).toBeVisible();
    await page.getByRole("main").getByRole("link", { name: "Zur Übersicht" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

test("Eine Einladung sagt in jedem Zustand, wie es weitergeht", async ({ page, world }) => {
  const invite = (data: { acceptedAt?: Date; expiresAt?: Date }) =>
    db.invitation.create({ data: { organizationId: world.org.id, email: world.address("neu"), role: "MEMBER", expiresAt: new Date(Date.now() + 86_400_000), ...data } });
  const [open, used, late] = [await invite({}), await invite({ acceptedAt: new Date() }), await invite({ expiresAt: new Date(Date.now() - 1000) })];

  await page.goto(`/invite/${used.token}`);
  await expect(page.getByText("Diese Einladung wurde schon angenommen.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Anmelden" })).toHaveAttribute("href", "/login");
  await page.goto(`/invite/${late.token}`);
  await expect(page.getByText("Diese Einladung ist abgelaufen.")).toBeVisible();
  await page.goto(`/invite/${open.token}`);
  await expect(page.getByRole("button", { name: /Google.*anmelden und beitreten/ })).toBeVisible();

  // Wer schon zum Team gehört, kommt mit jeder Einladung einfach ins Dashboard
  await world.signIn(page);
  for (const { token } of [open, used, late]) {
    await page.goto(`/invite/${token}`);
    await expect(page.getByText("Du gehörst schon zum Team.")).toBeVisible();
  }
  await page.getByRole("link", { name: "Zum Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
