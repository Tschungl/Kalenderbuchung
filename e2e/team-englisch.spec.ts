import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { DASHBOARD, fill, openDashboard } from "./support/filled";
import { expect, loginAs, test } from "./support/world";

/** Mo, Fr, Sa und So fehlen: Sie sind auch englisch, Di, Mi und Do decken eine Wochenzeile ab */
const GERMAN = /[äöüß„]|\b(der|das|den|dem|und|oder|nicht|kein|keine|ist|sind|wird|ein|eine|einen|dein|deine|mit|für|von|zu|zum|zur|bei|bis|bitte|noch|schon|alle|Uhr|Termin|Termine|Zeit|Tage|Woche|Anfrage|Anfragen|Gastgeber|Kunde|Kunden|Buchung|Buchungen|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Di|Mi|Do|Wann|Grund|Speichern|Löschen|Abbrechen|Schließen|Weiter|Dauer|Ort|Sprache|Einstellungen)\b/;
/** Was die Beispielfirma selbst geschrieben hat, dazu die Namen der Personen, Sprachen und Vorschläge für Kunden */
const OWN = /Beratung|Teamgespräch|Herbstaktion|Yogakurs|Wir besprechen Ihr Anliegen\.|Frage zu \w+|Erstens|Zweitens|Fragen zum Umbau|Was ist das Ziel\?|Neue Webseite|Zum ersten Mal dabei|Geht es auch abends\?|Um 19 Uhr müsste ich nachfragen\. Soll ich\?|Ja, gern\.|Der Gastgeber wurde gefragt\.|Arbeitet tagsüber|Gastgeber \d|Good (morning|afternoon|evening), Gastgeber|Baden-Württemberg|Zürich|Deutsch\b/g;

/** Kein deutsches Wort auf der Seite, auch nicht in Beschriftungen für Vorleseprogramme, und nichts steht seitlich über */
async function checkEnglish(page: Page, step: string) {
  await expect(page.locator("html"), step).toHaveAttribute("lang", "en");
  const texts = await page.evaluate(() => {
    // Beispiele in der Sprache der Kunden, z.B. die Vorschau der Buchungsseite
    const german = [...document.querySelectorAll<HTMLElement>("[lang=de], .branded")];
    const shown = (el: Element) => !german.some((box) => box.contains(el));
    const labels = [...document.querySelectorAll("*")].filter(shown).flatMap((el) => ["aria-label", "placeholder", "title", "alt"].map((name) => el.getAttribute(name)));
    const preview = german.map((box) => box.innerText);
    const text = preview.reduce((all, part) => (part ? all.replace(part, "") : all), document.body.innerText);
    return [document.title, text, ...labels].filter(Boolean).flatMap((t) => t!.split("\n"));
  });
  expect.soft([...new Set(texts)].filter((text) => GERMAN.test(text.replace(OWN, ""))), step).toEqual([]);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${step}: seitlich scrollbar`).toBeLessThanOrEqual(0);
}

for (const path of DASHBOARD) {
  test(`/dashboard${path}`, async ({ page, world }) => {
    await db.user.update({ where: { id: world.hosts[0].id }, data: { language: "EN" } });
    await openDashboard(page, world, await fill(world), path);
    await checkEnglish(page, path);
  });
}

test("Jede Person wählt ihre Sprache selbst", async ({ page, world }) => {
  await world.eventType({ title: "Beratung", slug: "beratung" });
  const [anna, ben] = world.hosts;
  await world.signIn(page);
  await page.goto("/dashboard/konto");
  await page.getByText("English", { exact: true }).click();
  await page.getByRole("region", { name: "Sprache" }).getByRole("button", { name: "Speichern" }).click();
  // Die Seite wechselt sofort, ohne neu zu laden
  await expect(page.getByRole("heading", { name: "My account" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your dashboard is now in English" })).toBeVisible();
  await checkEnglish(page, "Mein Konto");
  expect(await db.user.findUniqueOrThrow({ where: { id: ben.id } })).toMatchObject({ language: "DE" });

  // Die Mail an die Gastgeberin ist englisch, die an den Kunden bleibt deutsch
  const start = new Date(Date.now() + 5 * 86_400_000);
  start.setUTCHours(10, 0, 0, 0);
  await db.eventType.updateMany({ where: { organizationId: world.org.id }, data: { language: "DE" } });
  const { email } = await world.book(page, "beratung", "Kim", start);
  expect((await world.mails(anna.email!))[0]).toContain('<html lang="en">');
  expect((await world.mails(email))[0]).toContain('<html lang="de">');

  await page.getByText("Deutsch", { exact: true }).click();
  await page.getByRole("region", { name: "Language" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Mein Konto" })).toBeVisible();
});

test("Startseite und Anmeldung lassen sich umschalten, neue Personen bekommen das Dashboard in dieser Sprache", async ({ page, world }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Book appointments without the back and forth");
  await checkEnglish(page, "Startseite");
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await checkEnglish(page, "Anmeldung");

  const email = world.address("nora");
  await loginAs(page, { sub: `sub-${email}`, email, name: "Nora New" });
  await page.getByRole("button", { name: /Google/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await checkEnglish(page, "Neues Dashboard");
  expect(await db.user.findUniqueOrThrow({ where: { email } })).toMatchObject({ language: "EN" });
  await db.organization.deleteMany({ where: { memberships: { some: { user: { email } } } } });
  await db.user.deleteMany({ where: { email } });
});

test("Einladung, Anfrage und Freigabe folgen dem Link aus der Mail", async ({ page, world }) => {
  const { waiting, request } = await fill(world);
  const invitation = await db.invitation.create({ data: { organizationId: world.org.id, email: world.address("neu"), role: "MEMBER", invitedById: world.hosts[0].id, expiresAt: new Date(Date.now() + 86_400_000) } });
  for (const path of [`/invite/${invitation.token}`, `/booking/anfrage/${request.approvalToken}`, `/verhandlung/freigabe/${waiting.approvalToken}`]) {
    await page.goto(`${path}?lang=en`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await checkEnglish(page, path);
  }

  // Schlägt der Kunde mehrere Zeiten vor, sieht die Seite anders aus
  const start = waiting.pendingStart!;
  await db.negotiation.update({ where: { id: waiting.id }, data: { pendingStarts: [start, new Date(start.getTime() + 3_600_000)] } });
  await page.goto(`/verhandlung/freigabe/${waiting.approvalToken}?lang=en&ergebnis=vergeben`);
  await expect(page.getByRole("button", { name: /^Book / })).toHaveCount(2);
  await checkEnglish(page, "Mehrere Zeiten");
});
