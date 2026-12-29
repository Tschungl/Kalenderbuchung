import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { expect, test } from "./support/world";

type Person = { sub: string; email: string; name: string };

/** Ersetzt die Anmeldeseite von Google oder Microsoft: schickt sofort mit dieser Person zurück (ohne: Abbruch). */
async function loginAs(page: Page, person: Person | null) {
  const target = /accounts\.google\.com\/o\/oauth2|login\.microsoftonline\.com\/common\/oauth2/;
  await page.unroute(target);
  await page.route(target, (route) => {
    const request = new URL(route.request().url());
    const back = new URL(request.searchParams.get("redirect_uri")!);
    if (person) back.searchParams.set("code", Buffer.from(JSON.stringify(person)).toString("base64url"));
    else back.searchParams.set("error", "access_denied");
    const state = request.searchParams.get("state");
    if (state) back.searchParams.set("state", state);
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
}

const person = (name: string, email: string): Person => ({ sub: `sub-${email}`, email, name });
const roles = async (email: string) =>
  (await db.membership.findMany({ where: { user: { email } }, include: { organization: true } })).map((m) => ({ org: m.organization.slug, role: m.role }));

async function removePerson(email: string, ownOrg = false) {
  if (ownOrg) await db.organization.deleteMany({ where: { memberships: { some: { user: { email } } } } });
  await db.user.deleteMany({ where: { email } });
}

test("neue Person bekommt eine eigene Organisation und kann sich ab- und wieder anmelden", async ({ page, world }) => {
  const email = world.address("nina");
  await loginAs(page, person("Nina Neu", email));
  await page.goto("/login");
  await page.getByRole("button", { name: /Google/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nina");
  expect(await roles(email)).toEqual([expect.objectContaining({ role: "OWNER" })]);

  // In der Datenbank liegt nichts, womit sich jemand anmelden oder einen Kalender öffnen könnte
  const user = await db.user.findUniqueOrThrow({ where: { email }, include: { accounts: true, sessions: true } });
  expect(user.accounts[0]).toMatchObject({ access_token: expect.stringMatching(/^enc1:/), refresh_token: expect.stringMatching(/^enc1:/), id_token: null });
  expect(user.sessions[0].sessionToken).toMatch(/^h1:/);

  await page.context().clearCookies({ name: "authjs.session-token" });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("button", { name: /Google/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(await roles(email)).toHaveLength(1);
  await removePerson(email, true);
});

test("Abmelden beendet den Zugang", async ({ page, world, isMobile }) => {
  await world.signIn(page);
  await page.goto("/dashboard");
  if (isMobile) await page.getByRole("button", { name: "Mehr" }).last().click();
  await page.getByRole("button", { name: "Abmelden" }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await world.signIn(page); // der alte Schlüssel gilt nicht mehr
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("eingeladene Person tritt mit Google von selbst bei", async ({ page, world }) => {
  const email = world.address("tom");
  await db.invitation.create({ data: { organizationId: world.org.id, email, role: "MEMBER", expiresAt: new Date(Date.now() + 86_400_000) } });
  await loginAs(page, person("Tom Team", email));
  await page.goto("/login");
  await page.getByRole("button", { name: /Google/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(await roles(email)).toEqual([{ org: world.org.slug, role: "MEMBER" }]);

  // Dieselbe Adresse bei einem anderen Anbieter übernimmt das Konto nicht
  await page.context().clearCookies();
  await loginAs(page, { ...person("Tom Team", email), sub: "anderer" });
  await page.goto("/login");
  await page.getByRole("button", { name: /Microsoft/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "schon ein Konto" })).toBeVisible();
  await removePerson(email);
});

test("bei Microsoft zählt nur der Link aus der Einladung", async ({ page, world }) => {
  // Eine fremde Microsoft-Firma kann beliebige Adressen vergeben. Die Adresse allein beweist deshalb nichts.
  const email = world.address("mia");
  await world.signIn(page);
  await page.goto("/dashboard/team");
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Rolle", { exact: true }).selectOption("ADMIN");
  await page.getByRole("button", { name: "Einladung senden" }).click();
  await expect(page.getByText("Einladung verschickt")).toBeVisible();
  const link = (await world.mails(email))[0].match(/http:\/\/localhost:\d+\/invite\/[\w-]+/)![0];

  await page.context().clearCookies();
  await loginAs(page, person("Mia Extern", email));
  await page.goto("/login");
  await page.getByRole("button", { name: /Microsoft/ }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  expect(await roles(email)).toEqual([]);

  await page.goto(link);
  await page.getByRole("button", { name: /annehmen/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(await roles(email)).toEqual([{ org: world.org.slug, role: "ADMIN" }]);
  await page.goto(link);
  await expect(page.getByText("bereits angenommen")).toBeVisible();
  await removePerson(email);
});

test("Abbruch beim Anbieter wird erklärt", async ({ page }) => {
  await loginAs(page, null);
  await page.goto("/login");
  await page.getByRole("button", { name: /Google/ }).click();
  await expect(page).toHaveURL(/error=/);
  await expect(page.getByRole("alert").filter({ visible: true }).first()).toBeVisible();
});
